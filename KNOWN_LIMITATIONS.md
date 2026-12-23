# JFS-OS Known Limitations & External Dependencies

1. **Groq API Key (June AI):**
   - Intentionally left for the user to enter directly in **Settings → Integration Hub → Groq AI** (stored server-side only). June AI and `aiConfigured` will activate as soon as the key is saved and tested in the UI.
2. **Temporary Admin PIN (`1234`):**
   - Set per user instruction for initial activation; recommended to rotate `JFS_ADMIN_PASSWORD` to a strong password in Vercel Environment Variables after initial sign-in.
3. **Meta WhatsApp Business Platform (Level 2):**
   - Level 1 Click-to-Chat (`wa.me`) is fully operational. Automated bulk template delivery via Meta Cloud API requires an approved Meta Business Account, WABA ID, and permanent access token.
4. **Google Sheets Live Sync:**
   - Requires deploying `website/google-apps-script.js` and pasting the Web App URL into Settings → Google Sheets Sync.
