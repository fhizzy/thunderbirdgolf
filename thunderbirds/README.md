# ⛳ Thunderbirds Golf Scoring App
## Deploy in ~10 minutes — real-time sync across all phones

---

## STEP 1 — Create a free Firebase project (3 min)

1. Go to **https://console.firebase.google.com**
2. Click **"Add project"** → name it `thunderbirds-golf` → click through
3. In the left sidebar click **"Build" → "Realtime Database"**
4. Click **"Create Database"** → choose **United States** → Start in **test mode** → Enable
5. Click the **⚙️ gear icon** (top left) → **"Project settings"**
6. Scroll down to **"Your apps"** → click **"</>"** (web icon)
7. Register app name `thunderbirds` → click **"Register app"**
8. You'll see a `firebaseConfig` object — copy all the values

---

## STEP 2 — Paste your Firebase config (1 min)

Open `src/firebase.js` and replace the placeholder values:

```js
const firebaseConfig = {
  apiKey: "AIza...",           // ← paste yours
  authDomain: "thunderbirds-golf.firebaseapp.com",
  databaseURL: "https://thunderbirds-golf-default-rtdb.firebaseio.com",
  projectId: "thunderbirds-golf",
  storageBucket: "thunderbirds-golf.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc123"
}
```

---

## STEP 3 — Deploy to Vercel (5 min)

### Option A: Via GitHub (recommended)
1. Create a free account at **github.com** if needed
2. Create a new repo called `thunderbirds-golf`
3. Upload all these files to the repo
4. Go to **vercel.com** → sign in with GitHub → **"Add New Project"**
5. Select your repo → click **Deploy** (no config needed)
6. You'll get a URL like `thunderbirds-golf.vercel.app` ✅

### Option B: Vercel CLI (fastest if you have Node.js)
```bash
npm install
npm run build
npx vercel --prod
```

---

## STEP 4 — Share the link!
Text the URL to all 6 group scorers. Everyone sees live scores.

---

## How it works
- **One scorer per group** enters scores for their fivesome
- **Everyone** can see the Leaderboard, Skins, and Greenies in real time
- The green dot (top right) shows you're connected live
- Pace timer is shared — start it when the first group tees off

## Pots
| Pot | Amount | Rules |
|-----|--------|-------|
| 🏌️ Greenies | $750 | Closest on par 3s, must 2-putt |
| 🎯 Net Skins | $750 | Validate on next hole |
| 🏆 2 Low Net | $1,500 | 1st: $1,250 · 2nd: $250 |
| (Optional) Low Gross | $100 | |

**Money holders:** Walsh, Schwartz, Tauber, Yandle, Hill, Solaimani

---

Good luck Friday! ✈️⛳🍸🎲
