# Pathak Bati Choka

Single-page Firebase web app for a food ordering flow with:
- Customer signup/login
- Menu browsing and cart
- Checkout and order history
- Seller panel for products, offers, and orders

## Tech Stack

- HTML, CSS, JavaScript
- Firebase Authentication
- Cloud Firestore
- Firebase Hosting

## Project Files

- `index.html` - Main app UI
- `style.css` - Styling
- `app.js` - App logic
- `firebase.json` - Hosting config
- `firestore.rules` - Firestore security rules
- `env.example.js` - Example runtime env template
- `.env.example` - Example key list

## Local Setup

1. Create local env files (do not commit secrets):
- Copy `env.example.js` to `env.js`
- Copy `.env.example` to `.env` (optional, for your own reference)

2. Fill Firebase values in `env.js`:
- `FIREBASE_API_KEY`
- `FIREBASE_AUTH_DOMAIN`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_MESSAGING_SENDER_ID`
- `FIREBASE_APP_ID`
- `FIREBASE_MEASUREMENT_ID`
- `SELLER_UID`

3. Run locally:
- Open `index.html` directly in browser, or
- Serve with any static server

## Deploy (Firebase Hosting)

1. Login:
```bash
firebase login
```

2. Initialize project (if needed):
```bash
firebase use --add
```

3. Deploy:
```bash
firebase deploy
```

## Security Notes

- `env.js` and `.env` are ignored by `.gitignore`.
- Never commit real secrets or service account keys.
- Firebase Web config is client-side; protect data with strict Firestore rules.
