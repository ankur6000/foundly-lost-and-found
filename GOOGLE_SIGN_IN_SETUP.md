# Google sign-in setup for Foundly

Foundly already includes the Google OAuth flow. Configure a Google **Web application** OAuth client, add its credentials to `.env.local`, and restart the Next.js server.

## 1. Create the OAuth client in Google Cloud

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a Google Cloud project. This is separate from the MongoDB Atlas project.
2. Open **Google Auth Platform → Branding**. Set the app name to **Foundly**, choose a support email, and complete the required contact details. For testing, keep the audience in testing mode and add the Google accounts that will test sign-in.
3. Open **Google Auth Platform → Clients → Create client**.
4. Choose **Web application**.
5. Add these local values:

   **Authorized JavaScript origins**

   ```text
   http://localhost:3000
   ```

   **Authorized redirect URIs**

   ```text
   http://localhost:3000/api/auth/google/callback
   ```

6. Create the client, then copy its **Client ID** and **Client secret**. Keep the secret private; do not put it in frontend code or share it in screenshots.

Google requires the redirect URI to exactly match the URI configured for the OAuth client. See Google’s [web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) and [OAuth client setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

## 2. Add credentials to `.env.local`

Open the `.env.local` file in the project root and set these values. Keep the existing `NEXT_PUBLIC_APP_URL` as shown for local development:

```env
GOOGLE_CLIENT_ID="paste-your-client-id.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="paste-your-client-secret"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

Do not add `NEXT_PUBLIC_` to either Google credential. The client secret must remain server-side.

## 3. Restart and try both flows

Stop the running development server, then start it again so Next.js loads the new environment variables:

```powershell
npm run dev
```

Open `http://localhost:3000/login` and choose **Continue with Google** to sign in to an existing Foundly account. On `/register`, the same button verifies the Google email and begins account creation; complete the remaining required profile fields.

## 4. Production setup

When deploying, change `NEXT_PUBLIC_APP_URL` to the exact public HTTPS origin, for example `https://foundly.example.com`. Add that origin under **Authorized JavaScript origins**, and add this exact redirect URI under **Authorized redirect URIs**:

```text
https://foundly.example.com/api/auth/google/callback
```

Use the production client credentials in the deployment platform’s server environment. Do not reuse `localhost` as a production redirect. If the consent screen is still in testing mode, only the test users configured in Google Auth Platform can sign in.
