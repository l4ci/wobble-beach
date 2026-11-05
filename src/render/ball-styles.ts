import { t, type TextKey } from '../i18n';
export interface BallStyle { /** Anzeigename in der aktiven Sprache (Getter: wechselt mit der Sprache). */ readonly name: string; draw(ctx: CanvasRenderingContext2D, R: number): void }

// ---------- Ballmuster (Index wird aus der Ball-Ausrüstung abgeleitet) ----------
const RAW_STYLES: readonly { draw: BallStyle['draw'] }[] = [
  { draw: (ctx, R) => {            // weiß, 6 Gruppen à 3 parallele Streifen
      ctx.fillStyle = '#f6f2e8'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(40,40,50,.6)'; ctx.lineWidth = 1.4;
      // drei Sektoren à 120°, in jedem drei parallele, leicht gebogene Streifen – Gruppen kreuzen sich nicht
      for (let k = 0; k < 3; k++) {
        ctx.save(); ctx.rotate(k * 2 * Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.3, -Math.PI / 3, Math.PI / 3); ctx.closePath(); ctx.clip();
        for (const off of [-R * 0.5, -R * 0.17, R * 0.17, R * 0.5]) { ctx.beginPath(); ctx.moveTo(0, off * 0.7); ctx.quadraticCurveTo(R * 0.7, off * 1.15, R * 1.3, off * 0.9); ctx.stroke(); }
        ctx.restore();
      }
      for (let k = 0; k < 3; k++) { ctx.save(); ctx.rotate(k * 2 * Math.PI / 3 + Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 1.3, 0); ctx.stroke(); ctx.restore(); }   // Sektorgrenzen
    } },
  { draw: (ctx, R) => {                          // 8 geschwungene Bahnen, blau/gelb
      ctx.fillStyle = '#1b5fc9'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ffd21f';
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1);
        ctx.bezierCurveTo(R * 0.5, R * 0.5, R * 0.3, R * 0.2, 0, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(R * 0.9, -R * 0.1, R * 1.1, R * 0.6, R * 0.2, R * 1.1); ctx.stroke();
        ctx.restore();
      }
    } },
  { draw: (ctx, R) => {                 // gelb/weiß/blau in geschwungenen Keilen
      const cols = ['#ffd21f', '#f8f8f8', '#2f8cff', '#ffd21f', '#f8f8f8', '#2f8cff'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k];
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, R * 0.0);
        ctx.lineTo(R * 1.2, -R * 1.2); ctx.lineTo(0, -R * 1.2); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.5, R * 0.35, R * 1.2, 0); ctx.stroke(); ctx.restore(); }
    } },
  { draw: (ctx, R) => {                      // rot/grün/weiß Panels (Hallen-Look)
      ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const cols = ['#e63946', '#2ecc71'];
      for (let k = 0; k < 6; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.fillStyle = cols[k % 2];
        ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2);
        ctx.lineTo(R * 1.1, R * 0.2); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 0.15, R * 0.08); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(R * 0.15, -R * 0.08); ctx.quadraticCurveTo(R * 0.6, -R * 0.45, R * 1.1, -R * 0.2); ctx.moveTo(R * 0.15, R * 0.08); ctx.quadraticCurveTo(R * 0.6, R * 0.45, R * 1.1, R * 0.2); ctx.stroke(); ctx.restore(); }
    } },
  { draw: (ctx, R) => {                    // brauner Lederball mit dunklen Nähten
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R);
      g.addColorStop(0, '#d9a76a'); g.addColorStop(1, '#9a6a3a'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(60,30,10,.7)'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(k * Math.PI / 4);
        ctx.beginPath(); ctx.moveTo(-R, 0); ctx.quadraticCurveTo(0, R * 0.25, R, 0); ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,230,180,.45)'; ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) { ctx.save(); ctx.rotate(k * Math.PI / 4); ctx.beginPath(); ctx.moveTo(-R, 2.5); ctx.quadraticCurveTo(0, R * 0.25 + 2.5, R, 2.5); ctx.stroke(); ctx.restore(); }
      ctx.setLineDash([]);
    } },
  { draw: (ctx, R) => {                   // weiß mit zwei farbigen Bändern
      ctx.fillStyle = '#fafafa'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-R, -R * 0.45); ctx.quadraticCurveTo(0, -R * 0.15, R, -R * 0.45); ctx.lineTo(R, -R * 0.15); ctx.quadraticCurveTo(0, R * 0.15, -R, -R * 0.15); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9b5cff'; ctx.beginPath(); ctx.moveTo(-R, R * 0.2); ctx.quadraticCurveTo(0, R * 0.5, R, R * 0.2); ctx.lineTo(R, R * 0.5); ctx.quadraticCurveTo(0, R * 0.8, -R, R * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.2;
      for (const y of [-0.45, -0.15, 0.2, 0.5]) { ctx.beginPath(); ctx.moveTo(-R, R * y); ctx.quadraticCurveTo(0, R * y + R * 0.3, R, R * y); ctx.stroke(); }
    } },
  { draw: (ctx, R) => {                        // weiß mit schwarzen Fünfecken
      ctx.fillStyle = '#f7f7f7'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const pent = (cx: number, cy: number, r: number, rot: number) => { ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = rot + i * 2 * Math.PI / 5; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } ctx.closePath(); };
      ctx.fillStyle = '#1d1d22'; pent(0, 0, R * 0.3, -Math.PI / 2); ctx.fill();
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; pent(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78, R * 0.26, a); ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3); ctx.lineTo(Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55); ctx.stroke(); }
    } },
  { draw: (ctx, R) => {                     // orange mit schwarzen Nähten
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#ff9a3c'); g.addColorStop(1, '#d9601a');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-R, 0); ctx.lineTo(R, 0); ctx.moveTo(0, -R); ctx.lineTo(0, R); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-R * 0.75, -R); ctx.quadraticCurveTo(-R * 0.2, 0, -R * 0.75, R); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(R * 0.75, -R); ctx.quadraticCurveTo(R * 0.2, 0, R * 0.75, R); ctx.stroke();
    } },
  { draw: (ctx, R) => {                     // gelbgrün mit weißer Naht
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#e8ff5c'); g.addColorStop(1, '#a8c414');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#fafafa'; ctx.lineWidth = R * 0.14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-R * 0.85, -R * 0.55); ctx.quadraticCurveTo(R * 0.1, -R * 0.1, -R * 0.1, R * 0.95); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(R * 0.85, R * 0.55); ctx.quadraticCurveTo(-R * 0.1, R * 0.1, R * 0.1, -R * 0.95); ctx.stroke();
    } },
  { draw: (ctx, R) => {                   // grün mit dunklen Streifen
      ctx.fillStyle = '#5fcf5a'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.strokeStyle = '#1f7a2e'; ctx.lineWidth = R * 0.16; ctx.lineCap = 'round';
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, -R * 1.1); ctx.quadraticCurveTo(R * 0.25, 0, 0, R * 1.1); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.arc(0, 0, R * 0.09, 0, Math.PI * 2); ctx.fill();
    } },
  { draw: (ctx, R) => {                     // sechs bunte Segmente
      const cols = ['#e63946', '#ff8c42', '#ffd21f', '#2ecc71', '#2f8cff', '#9b5cff'];
      for (let k = 0; k < 6; k++) { ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.3, k * Math.PI / 3, (k + 1) * Math.PI / 3); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.2;
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 1.3, 0); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, R * 0.18, 0, Math.PI * 2); ctx.fill();
    } },
  { draw: (ctx, R) => {                    // blau mit grünen Kontinenten
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#5fb8ff'); g.addColorStop(1, '#1d5fb4');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#3cb043';
      const land = (cx: number, cy: number, pts: number[][]) => { ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(cx + x * R, cy + y * R) : ctx.moveTo(cx + x * R, cy + y * R)); ctx.closePath(); ctx.fill(); };
      land(-R * 0.35, -R * 0.3, [[-0.25, -0.2], [0.1, -0.35], [0.3, -0.1], [0.15, 0.25], [-0.1, 0.4], [-0.3, 0.1]]);
      land(R * 0.4, R * 0.1, [[-0.2, -0.3], [0.15, -0.4], [0.3, 0.0], [0.1, 0.35], [-0.15, 0.2]]);
      land(-R * 0.1, R * 0.6, [[-0.2, -0.1], [0.2, -0.15], [0.25, 0.1], [-0.1, 0.2]]);
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(R * 0.1, -R * 0.75, R * 0.35, R * 0.1, 0.3, 0, Math.PI * 2); ctx.fill();   // Wolke
    } },
  { draw: (ctx, R) => {                         // gelb mit Gesicht
      const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 2, 0, 0, R); g.addColorStop(0, '#fff07a'); g.addColorStop(1, '#f2b800');
      ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.ellipse(-R * 0.3, -R * 0.2, R * 0.1, R * 0.16, 0, 0, Math.PI * 2); ctx.ellipse(R * 0.3, -R * 0.2, R * 0.1, R * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = R * 0.1; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, R * 0.1, R * 0.5, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.fillStyle = 'rgba(255,120,120,.45)'; ctx.beginPath(); ctx.arc(-R * 0.55, R * 0.2, R * 0.14, 0, Math.PI * 2); ctx.arc(R * 0.55, R * 0.2, R * 0.14, 0, Math.PI * 2); ctx.fill();
    } },
  { draw: (ctx, R) => {                          // rosa Glasur mit Streuseln
      ctx.fillStyle = '#e0a060'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff7fb0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.92, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb3d0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff7fb0'; ctx.beginPath(); ctx.arc(0, 0, R * 0.72, 0, Math.PI * 2); ctx.fill();
      const sp = ['#ffd21f', '#2ecc71', '#2f8cff', '#fff', '#e63946'];
      for (let k = 0; k < 14; k++) { const a = k * 2.4, r = R * (0.35 + (k % 3) * 0.14); ctx.save(); ctx.translate(Math.cos(a) * r, Math.sin(a) * r); ctx.rotate(a); ctx.fillStyle = sp[k % 5]; ctx.fillRect(-R * 0.09, -R * 0.03, R * 0.18, R * 0.06); ctx.restore(); }
      ctx.fillStyle = '#e0a060'; ctx.beginPath(); ctx.arc(0, 0, R * 0.22, 0, Math.PI * 2); ctx.fill();   // Loch (Teig)
    } },
  { draw: (ctx, R) => {                   // menu-logo panels: src/ui/components/logo.ts BALL_PANELS
      // The SVG's circle (50,50), radius 44 fills the existing render radius.
      // Keep its exact panel/seam coordinates; game shading stays in drawBall/ballThumb.
      ctx.save(); ctx.scale(R / 44, R / 44); ctx.translate(-50, -50);
      ctx.fillStyle = '#fff'; ctx.fillRect(6, 6, 88, 88);
      ctx.fillStyle = '#ffd21f';
      ctx.beginPath(); ctx.moveTo(50, 6); ctx.quadraticCurveTo(36, 46, 2, 62); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff';
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(50, 25, 86, 28); ctx.quadraticCurveTo(64.9, 44.9, 62.6, 74);
      ctx.quadraticCurveTo(48.9, 38.1, 14, 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd21f';
      ctx.beginPath(); ctx.moveTo(86, 28); ctx.quadraticCurveTo(60, 50, 62, 96); ctx.lineTo(100, 100); ctx.lineTo(100, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1d2340'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(50, 6); ctx.quadraticCurveTo(36, 46, 6, 62); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(44.9, 38.1, 62.6, 74); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(86, 28); ctx.quadraticCurveTo(60, 50, 62, 93); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(14, 30); ctx.quadraticCurveTo(50, 25, 86, 28); ctx.stroke();
      ctx.restore();
    } },
];

export const BALL_STYLES: readonly BallStyle[] = RAW_STYLES.map((b, i) => ({ get name() { return t(`ball.${i}` as TextKey); }, draw: b.draw }));

// Kleine Vorschau-Bilder für das Menü: eigenes Offscreen-Canvas, kein globaler ctx
export function ballThumb(style: BallStyle, size = 64): string {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const h = size / 2, R = h - 4;
  g.translate(h, h); g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.clip(); g.rotate(0.4);
  style.draw(g, R);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const sh = g.createRadialGradient(h - 10, h - 10, 3, h, h, R); sh.addColorStop(0, 'rgba(255,255,255,.45)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.3)');
  g.fillStyle = sh; g.beginPath(); g.arc(h, h, R, 0, Math.PI * 2); g.fill();
  return c.toDataURL();
}
