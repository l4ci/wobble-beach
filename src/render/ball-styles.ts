export interface BallStyle { name: string; draw(ctx: CanvasRenderingContext2D, R: number): void }

// ---------- Ballmuster (werden pro Satz zufällig gewählt) ----------
export const BALL_STYLES: readonly BallStyle[] = [
  { name: 'Klassisch 18 Panels', draw: (ctx, R) => {            // weiß, 6 Gruppen à 3 parallele Streifen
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
  { name: 'Swirl', draw: (ctx, R) => {                          // 8 geschwungene Bahnen, blau/gelb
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
  { name: 'Beach Tricolor', draw: (ctx, R) => {                 // gelb/weiß/blau in geschwungenen Keilen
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
  { name: 'Panel Mix', draw: (ctx, R) => {                      // rot/grün/weiß Panels (Hallen-Look)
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
  { name: 'Retro Leder', draw: (ctx, R) => {                    // brauner Lederball mit dunklen Nähten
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
  { name: 'Sunset Bands', draw: (ctx, R) => {                   // weiß mit zwei farbigen Bändern
      ctx.fillStyle = '#fafafa'; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-R, -R * 0.45); ctx.quadraticCurveTo(0, -R * 0.15, R, -R * 0.45); ctx.lineTo(R, -R * 0.15); ctx.quadraticCurveTo(0, R * 0.15, -R, -R * 0.15); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9b5cff'; ctx.beginPath(); ctx.moveTo(-R, R * 0.2); ctx.quadraticCurveTo(0, R * 0.5, R, R * 0.2); ctx.lineTo(R, R * 0.5); ctx.quadraticCurveTo(0, R * 0.8, -R, R * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.2;
      for (const y of [-0.45, -0.15, 0.2, 0.5]) { ctx.beginPath(); ctx.moveTo(-R, R * y); ctx.quadraticCurveTo(0, R * y + R * 0.3, R, R * y); ctx.stroke(); }
    } },
];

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
