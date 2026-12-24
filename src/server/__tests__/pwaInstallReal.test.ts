import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
describe('PWA install really installs',()=>{
 it('captures beforeinstallprompt at entry, not lazy UI',()=>{
  assert.match(read('src/main.tsx'),/import '\.\/components\/common\/pwaInstall'/);
  const s=read('src/components/common/pwaInstall.ts');
  assert.match(s,/beforeinstallprompt/); assert.match(s,/appinstalled/);
  assert.match(s,/getInstalledRelatedApps/); assert.match(s,/promptInstall/);
 });
 it('install control on every surface incl mobile',()=>{
  assert.match(read('src/components/navigation/MobileSidebarDrawer.tsx'),/PWAInstallButton variant="drawer"/);
  assert.match(read('src/components/navigation/DesktopSidebar.tsx'),/PWAInstallButton variant="sidebar"/);
  assert.match(read('src/components/landing/PreLoginLanding.tsx'),/PWAInstallButton variant="landing"/);
  assert.match(read('src/components/profile/AccentAndVoiceStudioPanel.tsx'),/PWAInstallButton/);
  const h=read('src/components/navigation/AppHeader.tsx');
  assert.doesNotMatch(h,/hidden lg:flex[^"]*Install/);
  assert.match(h,/if \(isInstallable\) \{\s+const outcome = await promptInstall\(\)/);
 });
 it('manifest installable + related app detection',()=>{
  const v=read('vite.config.ts');
  for(const k of ['related_applications','prefer_related_applications: false','pwa-maskable-512x512','display_override']) assert.ok(v.includes(k),k);
  const m=JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(m.display,'standalone'); assert.ok(m.icons.some((i:any)=>i.sizes==='512x512'));
  assert.equal(m.related_applications[0].platform,'webapp');
 });
 it('iOS honest manual steps, no fake install',()=>{
  const m=read('src/components/common/PWAInstallModal.tsx');
  assert.match(m,/Add to Home Screen/); assert.match(m,/Apple does not allow websites to install directly/);
  assert.match(m,/installing \? 'Opening install/);
 });
});
