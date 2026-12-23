# JFS-OS Known Limitations & External Dependencies

1. **Supabase Project Paused (`arqhpjdftkmjrzandlmq`)**:
   - During audit, `supabase projects list` showed the `JFS` project (`arqhpjdftkmjrzandlmq`) in `INACTIVE` (paused) state.
   - An account admin must click **Restore / Unpause** at `https://supabase.com/dashboard/project/arqhpjdftkmjrzandlmq`, then run `supabase db push` and set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` in Vercel.
2. **Groq API Key**:
   - Not present in the local workspace or Vercel environment. June AI requires a valid `GROQ_API_KEY` (configured either in Vercel env vars or via the admin Integration Settings Hub).
3. **Meta WhatsApp Business Platform (Level 2)**:
   - Level 1 Click-to-Chat (`wa.me`) is fully operational. Automated bulk template delivery via Meta Cloud API requires an approved Meta Business Account, WABA ID, and permanent access token.
4. **Google Sheets Live Sync**:
   - Requires the user to deploy `website/google-apps-script.js` and paste the Web App URL into Integration Settings → Google Sheets Sync.
