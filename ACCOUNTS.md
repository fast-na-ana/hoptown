# Accounts: set up the Firebase project

This has to be done once, by the owner of the game, with their own Google account. It takes about ten minutes and needs no payment card. Until it is done, the sign-in button stays hidden and everybody plays as a guest.

Checked against the Firebase docs in December 2026. Google moves its menus now and then, so a button may sit in a slightly different place.

## 1. Create the project
1. Open https://console.firebase.google.com and sign in with your Google account.
2. Click the button to create a new Firebase project.
3. Name it `Hoptown`. Click the pencil (**Edit**) under the name if you want to choose the project ID. Players see this ID in the Google window, and it can't be changed later.
4. Accept the terms and click **Continue**.
5. If it offers Gemini, you can switch that off.
6. Switch **Google Analytics off**, then click **Create project**.

Stay on the free **Spark** plan. If a page asks you to upgrade or add a card, you don't need it.

## 2. Turn on Google sign-in
1. On the left, open **Security → Authentication** and click **Get started**.
2. Open the **Sign-in method** tab and choose **Google**.
3. Switch on **Enable**.
4. Set the public name to `Hoptown` and pick a support email. Google can show that address to people who sign in, so pick one you don't mind showing.
5. Click **Save**. Leave every other sign-in method off.

## 3. Allow the game's address
1. Still in **Authentication**, open the **Settings** tab, then **Authorized domains**.
2. Click **Add domain**, enter `fast-na-ana.github.io` and click **Add**. No `https://` and no `/hoptown`.

## 4. Create the database
1. On the left, open **Databases & Storage → Firestore** and click **Create database**.
2. If it asks for an edition, choose **Standard**. Leave the database ID as `(default)`: only that one is free.
3. Choose the location. **This can't be changed later.** Pick the one closest to most of your players, for example `europe-west3` (Frankfurt) for Europe or `nam5` for the United States.
4. Choose **production mode**, not test mode. Test mode lets anybody change everything.
5. Click **Create**.

## 5. Paste the rules
1. In Firestore, open the **Rules** tab.
2. Delete everything in the box.
3. Paste the whole content of [`firestore.rules`](firestore.rules) from the `google-login` branch.
4. Click **Publish**.

Do this again whenever `firestore.rules` changes.

## 6. Register the game
1. Go to the project overview and click the **Web** icon (`</>`).
2. Enter `Hoptown` as the nickname. Leave **Firebase Hosting** unticked.
3. Click **Register app**.
4. The page now shows a block that starts with `const firebaseConfig = {`. Copy it and send it in the chat, or put it in `src/firebase-config.js` and run `npm run build`.

This block is not secret. It is part of every website that uses Firebase, and the rules protect the data. **Never share a password or a "service account" key.** Nobody needs those for this.
