# Reaudit fix notes (2026-12-24)

## Dead art — owner deletion required
The reaudit found ~13.6 MB of dead Barnaby art under `src/assets/images`
and `public/`. This fix sweep was not allowed to delete files, and a
path-manifest push cannot express deletions, so the art is still in the
repo. Owner action: delete the unused poses in a normal commit
(verify with a reference search first), which also shrinks the bundle.

## Not code-fixable here (owner / live verification)
- Deployed Supabase/Firestore rules and Render env persistence.
- Real Web Push delivery (needs VAPID keys configured on the server;
  scheduling code is in place and reports honestly when unconfigured).
- Real SMS OTP delivery (needs an SMS provider).
- OPPO ear/mic/PWA and iOS behaviour.
