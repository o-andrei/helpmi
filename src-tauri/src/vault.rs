//! Keeps secrets such as API keys unreadable in the database. They are encrypted
//! with one random key, which stays in the system's own password store.

use std::sync::Mutex;

use base64::{Engine, prelude::BASE64_STANDARD};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, Generate, Key, KeyInit, Payload},
};
use keyring::{Entry, Error};
use tauri::{AppHandle, Manager};

type VaultKey = Key<XChaCha20Poly1305>;
const NONCE_LENGTH: usize = 24;

/// Read once, so the system asks for permission at most once each time the app runs.
#[derive(Default)]
pub struct Vault(Mutex<Option<VaultKey>>);

impl Vault {
    pub fn key(&self) -> Result<VaultKey, String> {
        let mut known = self.0.lock().map_err(|e| e.to_string())?;
        if let Some(key) = *known {
            return Ok(key);
        }
        let key = load_key("com.helpmi.desktop")?;
        *known = Some(key);
        Ok(key)
    }
}

/// A new key is made only when there is none. Any other failure must not replace a key that is in use.
fn load_key(service: &str) -> Result<VaultKey, String> {
    let failed = |e: Error| format!("Helpmi could not use your computer's password store: {e}");
    let entry = Entry::new(service, "vault").map_err(failed)?;
    match entry.get_secret() {
        Ok(bytes) => VaultKey::try_from(bytes.as_slice())
            .map_err(|_| "Helpmi's key in your computer's password store is damaged.".into()),
        Err(Error::NoEntry) => {
            let key = VaultKey::generate();
            entry.set_secret(&key).map_err(failed)?;
            Ok(key)
        }
        Err(e) => Err(failed(e)),
    }
}

/// `name` is tied in, so one sealed value cannot be passed off as another.
pub fn encrypt(key: &VaultKey, name: &str, text: &str) -> Result<String, String> {
    let nonce = XNonce::generate();
    let payload = Payload { msg: text.as_bytes(), aad: name.as_bytes() };
    let sealed = XChaCha20Poly1305::new(key)
        .encrypt(&nonce, payload)
        .map_err(|_| "Could not encrypt this.")?;
    Ok(BASE64_STANDARD.encode([nonce.as_slice(), &sealed].concat()))
}

pub fn decrypt(key: &VaultKey, name: &str, sealed: &str) -> Result<String, String> {
    const DAMAGED: &str = "This was not encrypted on this computer, or it is damaged.";
    let bytes = BASE64_STANDARD.decode(sealed).map_err(|_| DAMAGED)?;
    let (nonce, msg) = bytes.split_at_checked(NONCE_LENGTH).ok_or(DAMAGED)?;
    let nonce = XNonce::try_from(nonce).map_err(|_| DAMAGED)?;
    let text = XChaCha20Poly1305::new(key)
        .decrypt(&nonce, Payload { msg, aad: name.as_bytes() })
        .map_err(|_| DAMAGED)?;
    String::from_utf8(text).map_err(|_| DAMAGED.into())
}

/// The password store may wait for the user, so this stays off the main thread.
async fn with_key(
    app: AppHandle,
    work: impl FnOnce(&VaultKey) -> Result<String, String> + Send + 'static,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<Vault>().key()?))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn seal(app: AppHandle, name: String, text: String) -> Result<String, String> {
    with_key(app, move |key| encrypt(key, &name, &text)).await
}

#[tauri::command]
pub async fn unseal(app: AppHandle, name: String, sealed: String) -> Result<String, String> {
    with_key(app, move |key| decrypt(key, &name, &sealed)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_value_opens_again_and_hides_its_text() {
        let key = VaultKey::generate();
        let sealed = encrypt(&key, "ai_api_key", "sk-é").unwrap();
        assert!(!sealed.contains("sk-"));
        assert_eq!(decrypt(&key, "ai_api_key", &sealed).unwrap(), "sk-é");
        assert_ne!(sealed, encrypt(&key, "ai_api_key", "sk-é").unwrap());
    }

    #[test]
    fn another_key_another_name_or_a_changed_value_is_refused() {
        let key = VaultKey::generate();
        let sealed = encrypt(&key, "ai_api_key", "sk-1").unwrap();
        assert!(decrypt(&VaultKey::generate(), "ai_api_key", &sealed).is_err());
        assert!(decrypt(&key, "canvas_ics_url", &sealed).is_err());
        let mut bytes = BASE64_STANDARD.decode(&sealed).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        assert!(decrypt(&key, "ai_api_key", &BASE64_STANDARD.encode(bytes)).is_err());
        assert!(decrypt(&key, "ai_api_key", "c2hvcnQ=").is_err());
        assert!(decrypt(&key, "ai_api_key", "not base64!").is_err());
    }

    /// Uses the real password store, so it runs only when asked: cargo test -- --ignored
    #[test]
    #[ignore]
    fn the_key_is_kept_by_the_system() {
        let service = "com.helpmi.desktop.test";
        let key = load_key(service).unwrap();
        assert_eq!(load_key(service).unwrap(), key);
        Entry::new(service, "vault").unwrap().delete_credential().unwrap();
    }
}
