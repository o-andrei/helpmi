# Helpmi

A desktop study app for Mac and Windows. Everything is stored on your computer and works without an account.

- **Today and Calendar:** what is due this week (through Monday morning), classes and exams. The week view shows only the hours you use, and the day view also shows your notes. A red line marks the current time. Click a day or time to add something, use Select to delete or finish several things at once, and tick **Only this day** to change or remove one day of a repeating event.
- **Canvas sync:** paste your calendar feed link in Settings. In Canvas it is under Calendar > Calendar Feed. Helpmi syncs when it opens, or with Cmd/Ctrl+S.
- **Add:** type a sentence such as "BIO 101 lecture MWF 10:15-11:05, Sep 3 to Dec 10", or upload a syllabus. You check everything before it is saved. Cmd/Ctrl+N opens it.
- **Study:** practice questions of eight kinds (choice, fill in, matching, sorting, ordering, numbers that change every time and more) and lessons with sliders, live graphs, drawings and worked examples, which grow part by part to any length. Mock tests can be timed, typed or multiple choice, and checked as you go or at the end, with a solution for every question. Copy a prompt into any AI app and paste its answer back, or work without AI: write questions in a quick format, paste a practice exam or a card list, or find terms in your own material. Missed questions come back on the right day, and new ones are spread out until the exam. A visual map shows how the ideas connect, with notes and pictures to click through. Cards and notes are there too.
- **Focus timer and study log:** time your work, record what you learned and keep a streak.
- **Sync (optional):** create an account in Settings to keep several computers the same. See [Accounts and sync](#accounts-and-sync).
- **Move to another computer without an account:** export a `.helpmi` file in Settings and import it there.

## Install

Download the `.dmg` (Mac) or `.exe` (Windows) from Releases. The app is not signed with a paid certificate, so the first launch shows a warning:

- **Mac:** open Helpmi once and close the warning, then go to System Settings > Privacy & Security and choose **Open Anyway**.
- **Windows:** choose **More info**, then **Run anyway**.

## Accounts and sync

An account is optional. Create one with your email, Google, GitHub or Microsoft. With one, Helpmi syncs when it opens, shortly after each change, and with the **Sync** button or Cmd/Ctrl+S.

- **Only you can read your data.** It is encrypted on your computer before it is sent, with a key that only your password or your recovery code can open. The server never gets either one.
- **Google, GitHub and Microsoft only prove who you are.** They cannot open your data, so you also choose a Helpmi password and type it once on each new computer.
- **Save your recovery code.** It is shown once, when you sign up. If you forget your password, you need this code or a computer that is still signed in. Without either, the online copy cannot be opened by anyone. What is on your computers stays there.
- **The newest change wins.** If two computers changed the same study set, both sets of changes are kept.
- **Never synced:** API keys, AI sign-ins, the Canvas link, your name and the theme.
- The server can see your email, when you sync, which kind of computer you use, and how much data you have, but not what is in it. The [privacy policy](https://o-andrei.github.io/helpmi/privacy) has the details.

In Settings you can change your email or password, turn on two-step login, see and sign out your computers, and delete the account with everything in it.

The server is a Supabase project. Its tables and access rules are in `supabase/migrations`, and `supabase/tests/attacks.sql` tries to break them.

## AI features

These are optional. Choose one in Settings:

- **OpenRouter:** connect a free account in your browser. Its free models have a daily limit.
- **ChatGPT plan:** sign in to use the Go, Plus, Pro or Business plan you already have.
- **Your own API key:** Google Gemini, OpenAI, Mistral, Groq, DeepSeek, xAI or another OpenAI-compatible service.
- **On your computer:** Ollama or LM Studio.

Or connect nothing: **Add > Any AI app** has a prompt to copy into any AI app with a photo or file of your class info. Paste its answer back and Helpmi reads the courses, weekly events, assignments and exams from it. Courses are matched in any upper or lower case, and new ones are created for you.

The text you ask the AI to read is sent to that provider. Images and scans are turned into text on your computer first.

API keys, sign-ins and the Canvas link are encrypted with a key kept in your computer's password store (Keychain on a Mac, Credential Manager on Windows). They are never included in exports. macOS may ask for permission after an update, because the app is not signed.

## Development

Built with Tauri 2, React, TypeScript, Tailwind and SQLite. Needs Node 22+ and [Rust](https://rustup.rs).

    npm install
    npm run tauri dev     # run the app
    npm test              # run the tests
    npm run tauri build   # build installers for this OS

To release, set the version in `src-tauri/tauri.conf.json`, then push a matching tag such as `v0.1.0`. GitHub Actions builds the installers into a draft release.

Database changes go in a new file in `src-tauri/migrations`, listed in `src-tauri/src/lib.rs`. Never edit a migration that has shipped.

## License

[MIT](LICENSE)
