//! End-to-end encryption for synced data. The server gets only what this module has locked:
//! it never sees the password, the recovery code or the data key.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::{Engine, prelude::BASE64_STANDARD};
use chacha20poly1305::{
    XChaCha20Poly1305,
    aead::{Generate, Key, KeyInit},
};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use tauri::{AppHandle, Manager};

use crate::vault::{Vault, decrypt, encrypt};

type DataKey = Key<XChaCha20Poly1305>;

/// Names tie each locked key to its use, so one cannot be passed off as another.
const PASSWORD_KEY: &str = "password key";
const RECOVERY_KEY: &str = "recovery key";
const LOCAL_KEY: &str = "account_key";

/// Letters and digits that are not mistaken for each other.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH: usize = 32;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordKeys {
    /// What the server knows as the password. It says nothing about the key that opens the data.
    login: String,
    password_key: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    code: String,
    recovery_key: String,
}

#[derive(Deserialize)]
pub struct Item {
    name: String,
    text: String,
}

#[derive(Serialize, Deserialize)]
pub struct Locked {
    id: String,
    data: String,
}

/// Slow on purpose, so guessing passwords is expensive.
fn stretch(secret: &str, salt: &str) -> Result<[u8; 64], String> {
    let params = Params::new(64 * 1024, 3, 1, Some(64)).map_err(|e| e.to_string())?;
    let mut out = [0; 64];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret.as_bytes(), salt.as_bytes(), &mut out)
        .map_err(|e| e.to_string())?;
    Ok(out)
}

fn key_from(bytes: &[u8]) -> Result<DataKey, String> {
    DataKey::try_from(bytes).map_err(|_| "This key is damaged.".into())
}

/// The login password, and the key that locks the data key. Neither can be worked out from the other.
fn from_password(email: &str, password: &str) -> Result<(String, DataKey), String> {
    let bytes = stretch(password, &format!("helpmi password {}", email.trim().to_lowercase()))?;
    Ok((BASE64_STANDARD.encode(&bytes[..32]), key_from(&bytes[32..])?))
}

fn from_code(code: &str) -> Result<DataKey, String> {
    let clean: String = code
        .to_uppercase()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| match c {
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        })
        .collect();
    if clean.len() != CODE_LENGTH {
        return Err(format!("A recovery code has {CODE_LENGTH} letters and digits."));
    }
    key_from(&stretch(&clean, "helpmi recovery code")?[32..])
}

fn wrap(with: &DataKey, name: &str, key: &DataKey) -> Result<String, String> {
    encrypt(with, name, &BASE64_STANDARD.encode(key))
}

fn unwrap(with: &DataKey, name: &str, locked: &str) -> Result<DataKey, String> {
    let text = decrypt(with, name, locked)?;
    key_from(&BASE64_STANDARD.decode(text).map_err(|e| e.to_string())?)
}

fn password_keys(email: &str, password: &str, key: &DataKey) -> Result<PasswordKeys, String> {
    let (login, lock) = from_password(email, password)?;
    Ok(PasswordKeys { login, password_key: wrap(&lock, PASSWORD_KEY, key)? })
}

fn recovery(key: &DataKey) -> Result<Recovery, String> {
    let random = DataKey::generate();
    let letters: Vec<char> = random.iter().map(|b| ALPHABET[(b % 32) as usize] as char).collect();
    let code = letters.chunks(4).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>().join("-");
    let recovery_key = wrap(&from_code(&code)?, RECOVERY_KEY, key)?;
    Ok(Recovery { code, recovery_key })
}

/// `locked` may hold two, because a password change can stop halfway.
fn open_with_password(email: &str, password: &str, locked: &[String]) -> Result<DataKey, String> {
    let (_, lock) = from_password(email, password)?;
    locked
        .iter()
        .find_map(|l| unwrap(&lock, PASSWORD_KEY, l).ok())
        .ok_or("This password does not open your data. Use your recovery code.".into())
}

/// Hides what an item is, while every computer still gives it the same id.
fn item_id(key: &DataKey, name: &str) -> Result<String, String> {
    let mut mac = <Hmac<Sha256> as KeyInit>::new_from_slice(key).map_err(|e| e.to_string())?;
    mac.update(b"item id ");
    mac.update(name.as_bytes());
    Ok(mac.finalize().into_bytes().iter().map(|b| format!("{b:02x}")).collect())
}

/// The id is tied in, so the server cannot swap one item for another.
fn lock(key: &DataKey, items: &[Item]) -> Result<Vec<Locked>, String> {
    items
        .iter()
        .map(|item| {
            let id = item_id(key, &item.name)?;
            let data = encrypt(key, &id, &item.text)?;
            Ok(Locked { id, data })
        })
        .collect()
}

fn open(key: &DataKey, items: &[Locked]) -> Vec<Option<String>> {
    items.iter().map(|item| decrypt(key, &item.id, &item.data).ok()).collect()
}

async fn off_main<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// On this computer the data key is itself locked by the vault, so the page only ever holds it sealed.
fn seal_key(app: &AppHandle, key: &DataKey) -> Result<String, String> {
    wrap(&app.state::<Vault>().key()?, LOCAL_KEY, key)
}

fn unseal_key(app: &AppHandle, sealed: &str) -> Result<DataKey, String> {
    unwrap(&app.state::<Vault>().key()?, LOCAL_KEY, sealed)
}

#[tauri::command]
pub async fn account_login(email: String, password: String) -> Result<String, String> {
    off_main(move || Ok(from_password(&email, &password)?.0)).await
}

#[tauri::command]
pub async fn account_new_key(app: AppHandle) -> Result<String, String> {
    off_main(move || seal_key(&app, &DataKey::generate())).await
}

#[tauri::command]
pub async fn account_open(app: AppHandle, email: String, password: String, locked: Vec<String>) -> Result<String, String> {
    off_main(move || seal_key(&app, &open_with_password(&email, &password, &locked)?)).await
}

#[tauri::command]
pub async fn account_recover(app: AppHandle, code: String, recovery_key: String) -> Result<String, String> {
    off_main(move || {
        let key = unwrap(&from_code(&code)?, RECOVERY_KEY, &recovery_key)
            .map_err(|_| "This recovery code is not the one for this account.")?;
        seal_key(&app, &key)
    })
    .await
}

#[tauri::command]
pub async fn account_password_keys(app: AppHandle, email: String, password: String, key: String) -> Result<PasswordKeys, String> {
    off_main(move || password_keys(&email, &password, &unseal_key(&app, &key)?)).await
}

#[tauri::command]
pub async fn account_recovery(app: AppHandle, key: String) -> Result<Recovery, String> {
    off_main(move || recovery(&unseal_key(&app, &key)?)).await
}

#[tauri::command]
pub async fn lock_items(app: AppHandle, key: String, items: Vec<Item>) -> Result<Vec<Locked>, String> {
    off_main(move || lock(&unseal_key(&app, &key)?, &items)).await
}

#[tauri::command]
pub async fn open_items(app: AppHandle, key: String, items: Vec<Locked>) -> Result<Vec<Option<String>>, String> {
    off_main(move || Ok(open(&unseal_key(&app, &key)?, &items))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const EMAIL: &str = "sam@example.com";

    #[test]
    fn the_password_opens_the_key_and_a_wrong_one_does_not() {
        let key = DataKey::generate();
        let made = password_keys(EMAIL, "correct horse battery", &key).unwrap();
        let locked = [made.password_key.clone()];
        assert_eq!(open_with_password(" Sam@Example.com ", "correct horse battery", &locked).unwrap(), key);
        assert!(open_with_password(EMAIL, "correct horse batterz", &locked).is_err());
        assert!(open_with_password("pat@example.com", "correct horse battery", &locked).is_err());
        // A password change that stopped halfway leaves the old one second.
        let newer = password_keys(EMAIL, "another password", &key).unwrap().password_key;
        let both = [newer, made.password_key];
        assert_eq!(open_with_password(EMAIL, "correct horse battery", &both).unwrap(), key);
    }

    #[test]
    fn what_the_server_gets_does_not_open_the_key() {
        let key = DataKey::generate();
        let made = password_keys(EMAIL, "correct horse battery", &key).unwrap();
        let login = key_from(&BASE64_STANDARD.decode(&made.login).unwrap()).unwrap();
        assert!(unwrap(&login, PASSWORD_KEY, &made.password_key).is_err());
        assert!(!made.login.contains("correct"));
        assert_eq!(from_password(EMAIL, "correct horse battery").unwrap().0, made.login);
    }

    #[test]
    fn the_recovery_code_opens_the_key_even_when_typed_loosely() {
        let key = DataKey::generate();
        let made = recovery(&key).unwrap();
        assert_eq!(made.code.len(), 39);
        let typed = made.code.to_lowercase().replace('-', " ").replace('0', "o").replace('1', "l");
        assert_eq!(unwrap(&from_code(&typed).unwrap(), RECOVERY_KEY, &made.recovery_key).unwrap(), key);
        assert!(from_code("ABCD").is_err());
        let other = recovery(&key).unwrap();
        assert_ne!(other.code, made.code);
        assert!(unwrap(&from_code(&other.code).unwrap(), RECOVERY_KEY, &made.recovery_key).is_err());
        assert!(unwrap(&from_code(&made.code).unwrap(), PASSWORD_KEY, &made.recovery_key).is_err());
    }

    #[test]
    fn items_hide_their_name_and_text_and_cannot_be_swapped() {
        let key = DataKey::generate();
        let item = |name: &str, text: &str| Item { name: name.into(), text: text.into() };
        let mut locked = lock(&key, &[item("courses:1", "Biology"), item("courses:2", "History")]).unwrap();
        assert_eq!(open(&key, &locked), [Some("Biology".into()), Some("History".into())]);
        assert_eq!(lock(&key, &[item("courses:1", "Changed")]).unwrap()[0].id, locked[0].id);
        assert_ne!(lock(&DataKey::generate(), &[item("courses:1", "")]).unwrap()[0].id, locked[0].id);
        assert!(!locked[0].id.contains("courses") && !locked[0].data.contains("Biology"));
        assert_eq!(open(&DataKey::generate(), &locked), [None, None]);
        let (a, b) = locked.split_at_mut(1);
        std::mem::swap(&mut a[0].data, &mut b[0].data);
        assert_eq!(open(&key, &locked), [None, None]);
    }
}
