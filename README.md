# Expense Tracker (Multi-User · GitHub Pages + Firebase)

A zero-build, multi-user personal expense tracker built with vanilla HTML, CSS, ES Modules, **Firebase Authentication**, **Cloud Firestore**, and **Chart.js**. Designed to host directly on **GitHub Pages** with per-user login and isolated cloud storage.

## Features

- **Multi-User Accounts**: Email & Password sign-up, sign-in, password reset, and sign-out. Every user's expenses and settings are isolated in Firestore under `/users/{uid}`.
- **Date-Aware Entry & View**: Expense entry and history default to **today's local date**, with quick switching to any date, **This Week**, **This Month**, **Last 6 Months**, or a **Custom Date Range**.
- **Category-Wise Trends**:
  - Interactive **Category Breakdown** (doughnut chart + ranked share bars).
  - **Category-Wise Trends Over Time** (daily or monthly multi-series **Line** or **Stacked Bar** chart).
- **Custom Categories & Currency**: Defaults to **INR (`₹`)**; customize currency (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `CAD`, `AUD`) and add custom categories in **Settings**.
- **Edit, Delete & CSV Export**: Update or remove transactions anytime and export filtered expenses to CSV.

---

## 1. Firebase Setup (Required Once)

1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a new project (Spark free plan is sufficient).
2. **Enable Authentication**:
   - Open **Build → Authentication → Get started**.
   - Under **Sign-in method**, enable **Email/Password** and click **Save**.
3. **Create Cloud Firestore**:
   - Open **Build → Firestore Database → Create database**.
   - Start in **Production mode** and choose a location close to your users.
4. **Publish Security Rules**:
   - Open **Firestore Database → Rules**.
   - Copy the contents of [`firestore.rules`](./firestore.rules) into the editor and click **Publish**.
5. **Register a Web App & Copy Config**:
   - Open **Project settings** (gear icon) → **Your apps** → click the Web (`</>`) icon.
   - Copy the `firebaseConfig` object and paste it into [`js/firebase-config.js`](./js/firebase-config.js).
6. **Authorize Your Domains**:
   - Open **Authentication → Settings → Authorized domains**.
   - Ensure `localhost` (for local testing) and `<your-github-username>.github.io` (for GitHub Pages) are listed.

---

## 2. Run Locally

Serve the folder with any static HTTP server (Python is preinstalled on most systems):

```bash
python -m http.server 8000
```

Then open:
- App: `http://localhost:8000/`
- Unit tests: `http://localhost:8000/tests/unit-tests.html`

---

## 3. Deploy to GitHub Pages

1. Push this repository (including `.nojekyll`, `index.html`, `css/`, `js/`, and `README.md`) to a GitHub repository.
2. Open your repository on GitHub → **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. Wait ~1–2 minutes for GitHub Pages to publish your live URL (`https://<your-username>.github.io/<repo-name>/`).
6. Confirm `<your-username>.github.io` is added in **Firebase Console → Authentication → Settings → Authorized domains**.

---

## 4. Install as a Phone App (PWA)

Once hosted on GitHub Pages (HTTPS), you can install Expense Tracker directly on your phone without an app store:

- **Android (Chrome / Edge / Samsung Internet)**: Open your live GitHub Pages URL, tap **Install App** (or browser menu **⋮ → Add to Home screen / Install app**).
- **iPhone / iPad (Safari)**: Open your live GitHub Pages URL, tap **Share** (`↑`), then select **Add to Home Screen**.

---

## 5. Enable Firebase AI Logic (Voice Entry)

1. Open [Firebase Console](https://console.firebase.google.com/) → your project → **Build → AI Logic → Get started**.
2. Choose **Gemini Developer API** (free tier; no billing card required) and finish provisioning.
3. *(Recommended for production)* Enable **Build → App Check** (reCAPTCHA v3) and set `AI_CONFIG.appCheckSiteKey` in [`js/firebase-config.js`](./js/firebase-config.js).


