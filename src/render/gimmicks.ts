import { inLayer, type Gimmick } from '../fx/gimmicks';
import type { Rng } from '../sim/rng';
import { KITE_BOAT_Y, kiteBoatX, kiteGeometry, splitCurve, type Curve } from '../fx/gimmick-geometry';
export { KITE_BOAT_DX, KITE_BOAT_Y, kiteBoatX } from '../fx/gimmick-geometry';

export interface SandEnv { frame: number }

/** Distant boat holding the kite string, drawn in the far-sea pass (the sky pass is painted over by the sea). Only with sea. */
export function drawKiteBoats(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], sea: boolean): void {
  if (!sea) return;
  for (const g of gimmicks) {
    if (g.type !== 'kite') continue;
    ctx.save();
    ctx.translate(g.cut ? g.cut.boat.x + g.v * g.dir * g.cut.elapsed : kiteBoatX(g), (g.cut?.boat.y ?? KITE_BOAT_Y) + Math.sin(g.t * 0.05) * 0.6); ctx.scale(g.dir, 1);
    ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.moveTo(-9, -1); ctx.lineTo(9, -1); ctx.lineTo(6, 3); ctx.lineTo(-7, 3); ctx.closePath(); ctx.fill();   // Rumpf
    ctx.fillStyle = g.col[0]; ctx.fillRect(-9, -1, 18, 1);                                                                                              // Streifen
    ctx.fillStyle = '#4a2a12'; ctx.fillRect(-0.5, -8, 1, 7);                                                                                           // Mast (Schnurhalter)
    ctx.restore();
  }
}

export function drawSkyGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], dark: string, rng: Rng, sea: boolean): void {
  for (const g of gimmicks) {
    if (!inLayer(g, 'sky')) continue;
    ctx.save();
    switch (g.type) {
    case 'fireworks': {
      ctx.translate(g.x, g.y);
      const fade = Math.min(1, g.t / 45, (1200 - g.t) / 90);
      // Three slow, distant blooms; no screen flash or particle side effects.
      for (let bloom = 0; bloom < 3; bloom++) {
        const phase = ((g.t + bloom * 110) % 360) / 360;
        const radius = 8 + phase * 25;
        ctx.globalAlpha = Math.max(0, fade * Math.sin(phase * Math.PI) * 0.85);
        ctx.strokeStyle = ['#ffd768', '#f49ba6', '#b6e6dc'][bloom]; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
        const bx = (bloom - 1) * 17, by = bloom === 1 ? -13 : 5;
        for (let ray = 0; ray < 12; ray++) {
          const angle = ray * Math.PI / 6 + bloom * 0.3;
          ctx.beginPath(); ctx.moveTo(bx + Math.cos(angle) * radius * 0.6, by + Math.sin(angle) * radius * 0.6);
          ctx.lineTo(bx + Math.cos(angle) * radius, by + Math.sin(angle) * radius); ctx.stroke();
        }
      }
      break;
    }
    case 'heartBirds': {
      ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.strokeStyle = '#fff4f2'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (const [x, y] of [[0, -7], [-25, 8]]) {
        const flap = Math.sin(g.t * 0.08 + x) * 5;
        ctx.beginPath(); ctx.moveTo(x - 12, y + flap); ctx.quadraticCurveTo(x - 4, y - 5, x, y); ctx.quadraticCurveTo(x + 4, y - 5, x + 12, y + flap); ctx.stroke();
        ctx.fillStyle = '#e7b658'; ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y + 1); ctx.lineTo(x + 2, y + 2); ctx.fill();
      }
      for (let i = 0; i < 4; i++) {
        ctx.save(); ctx.translate(-45 - i * 17, Math.sin(g.t * 0.025 + i) * 7);
        ctx.globalAlpha = 0.65 - i * 0.12; ctx.fillStyle = '#ee91a2';
        ctx.beginPath(); ctx.moveTo(0, 4); ctx.bezierCurveTo(-11, -2, -5, -9, 0, -4); ctx.bezierCurveTo(5, -9, 11, -2, 0, 4); ctx.fill(); ctx.restore();
      }
      break;
    }
    case 'rainbow': {
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = Math.max(0, Math.min(1, g.t / 60, (1200 - g.t) / 60));
      ctx.lineWidth = 4;
      for (let i = 0; i < 5; i++) { ctx.strokeStyle = ['#e87d78', '#f3b35f', '#f5d976', '#85b989', '#8aaee0'][i]; ctx.beginPath(); ctx.arc(0, 8, 47 - i * 4, Math.PI, 0); ctx.stroke(); }
      // Decorative pot and gold coins, with no link to game currency.
      ctx.fillStyle = '#3b4146'; ctx.beginPath(); ctx.ellipse(40, 12, 13, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#edc65e'; ctx.beginPath(); ctx.ellipse(40, 5, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#8b692e'; ctx.lineWidth = 0.8;
      for (const [x, y] of [[34, 5], [41, 3], [47, 5]]) { ctx.beginPath(); ctx.ellipse(x, y, 3, 2, 0, 0, Math.PI * 2); ctx.stroke(); }
      for (const [x, y] of [[-39, 12], [-24, 21]]) {
        ctx.strokeStyle = '#448154'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3, y + 8); ctx.stroke();
        ctx.fillStyle = '#559866'; ctx.beginPath(); ctx.arc(x - 4, y, 4, 0, Math.PI * 2); ctx.arc(x, y - 5, 4, 0, Math.PI * 2); ctx.arc(x + 4, y, 4, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'fireflies': {
      ctx.translate(g.x, g.y);
      const fade = Math.max(0, Math.min(1, g.t / 90, (1200 - g.t) / 90));
      for (let i = 0; i < 13; i++) {
        const x = Math.sin(i * 2.4) * 37 + Math.sin(g.t * 0.008 + i) * 6;
        const y = Math.cos(i * 1.7) * 19 + Math.sin(g.t * 0.012 + i * 2) * 4;
        ctx.globalAlpha = fade * (0.45 + 0.2 * Math.sin(g.t * 0.015 + i));
        ctx.fillStyle = '#e5eaa0'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = fade * 0.85; ctx.fillStyle = '#fff5b3'; ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'santa': {
      ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.strokeStyle = '#d4b572'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(5, 0); ctx.quadraticCurveTo(50, 8, 93, -4); ctx.stroke();
      for (const x of [43, 82]) {
        const step = Math.sin(g.t * 0.08 + x) * 4;
        ctx.strokeStyle = '#74513c'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (const leg of [-7, 7]) { ctx.beginPath(); ctx.moveTo(x + leg, -1); ctx.lineTo(x + leg - 4, 9 + step); ctx.lineTo(x + leg + 1, 11 + step); ctx.stroke(); }
        ctx.fillStyle = '#a47b56'; ctx.beginPath(); ctx.ellipse(x, -5, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x + 7, -6); ctx.lineTo(x + 10, -18); ctx.lineTo(x + 16, -15); ctx.lineTo(x + 18, -7); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#765740'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x + 12, -17); ctx.lineTo(x + 9, -27); ctx.lineTo(x + 4, -29); ctx.moveTo(x + 9, -24); ctx.lineTo(x + 14, -28); ctx.stroke();
        ctx.fillStyle = '#292c30'; ctx.beginPath(); ctx.arc(x + 15, -15, 1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b95949'; ctx.beginPath(); ctx.arc(x + 18, -10, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#b6363e'; ctx.beginPath(); ctx.moveTo(-29, -7); ctx.lineTo(-8, -3); ctx.quadraticCurveTo(9, 2, 14, -10); ctx.lineTo(16, 3); ctx.quadraticCurveTo(3, 13, -25, 6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#e8c779'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-31, 13); ctx.lineTo(12, 13); ctx.quadraticCurveTo(23, 13, 22, 6); ctx.stroke();
      ctx.fillStyle = '#6b7852'; ctx.beginPath(); ctx.ellipse(-24, -10, 9, 12, -0.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d64c4c'; ctx.beginPath(); ctx.ellipse(-5, -10, 9, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#efc5a2'; ctx.beginPath(); ctx.arc(-4, -23, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff6e8'; ctx.beginPath(); ctx.moveTo(-10, -22); ctx.quadraticCurveTo(-4, -9, 2, -22); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d64c4c'; ctx.beginPath(); ctx.moveTo(-11, -27); ctx.lineTo(-5, -37); ctx.lineTo(4, -27); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-11, -27); ctx.lineTo(3, -27); ctx.stroke();
      ctx.beginPath(); ctx.arc(-5, -37, 2, 0, Math.PI * 2); ctx.fillStyle = '#fff6e8'; ctx.fill();
      break;
    }
    case 'gulls': {
      // Möwen: groß, weiß, gleiten mit langsamem Flügelschlag
      ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (let i = 0; i < g.n; i++) {
        const bx = g.x - i * 40 * g.dir, by = g.y + (i % 2) * 18 + Math.sin(g.t * 0.05 + i) * 4;
        const f = Math.sin(g.t * 0.1 + i * 1.3) * 6;
        ctx.strokeStyle = '#f4f4f4';
        ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.quadraticCurveTo(bx - 4, by - 4, bx, by); ctx.quadraticCurveTo(bx + 4, by - 4, bx + 16, by + f); ctx.stroke();
        ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.lineTo(bx - 12, by + f * 0.75); ctx.moveTo(bx + 16, by + f); ctx.lineTo(bx + 12, by + f * 0.75); ctx.stroke();
        ctx.lineWidth = 2.5;
      }
      break;
    }
    case 'swallows': {
      // Schwalben: klein, dunkel, schnell und zackig
      ctx.strokeStyle = dark; ctx.lineWidth = 1.6;
      for (let i = 0; i < g.n; i++) {
        const bx = g.x - i * 18 * g.dir + Math.sin(g.t * 0.07 + i * 2) * 6, by = g.y + Math.sin(g.t * 0.09 + i * 1.7) * 14 + (i % 3) * 8;
        const f = Math.sin(g.t * 0.45 + i) * 4;
        ctx.beginPath(); ctx.moveTo(bx - 6, by + f); ctx.lineTo(bx, by - 1); ctx.lineTo(bx + 6, by + f); ctx.stroke();
      }
      break;
    }
    case 'heron': {
      // Reiher im Flug: gefalteter Hals, voller Körper und zwei nachgezogene Beine.
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.04) * 3); ctx.scale(g.dir, 1);
      const f = Math.sin(g.t * 0.07) * 14;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#596777'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-9, 3); ctx.lineTo(-30, 6); ctx.lineTo(-34, 5);
      ctx.moveTo(-7, 4); ctx.lineTo(-27, 10); ctx.lineTo(-31, 10); ctx.stroke();          // Beine hinter dem Rumpf
      ctx.strokeStyle = '#718394'; ctx.lineWidth = 0.9;
      ctx.fillStyle = '#ccd7e2';
      ctx.beginPath(); ctx.moveTo(5, -2);
      ctx.quadraticCurveTo(4, -12 + f * 0.5, -10, -17 + f * 1.2);
      ctx.lineTo(-17, -15 + f * 1.4); ctx.lineTo(-12, -7 + f);
      ctx.quadraticCurveTo(-5, 1, 8, 2); ctx.closePath(); ctx.fill(); ctx.stroke();     // ferner Flügel, feste Schulter
      ctx.fillStyle = '#f7f5ec';
      ctx.beginPath(); ctx.moveTo(-17, 1); ctx.lineTo(-22, 3); ctx.lineTo(-13, 4);
      ctx.quadraticCurveTo(-2, 9, 9, 3); ctx.quadraticCurveTo(18, 7, 22, 3);
      ctx.quadraticCurveTo(26, -1, 25, -8); ctx.quadraticCurveTo(30, -7, 31, -10);
      ctx.quadraticCurveTo(31, -14, 25, -14); ctx.quadraticCurveTo(17, -13, 19, -8);
      ctx.quadraticCurveTo(20, -7, 19, -4); ctx.quadraticCurveTo(18, -1, 13, -3);
      ctx.quadraticCurveTo(1, -8, -12, -3); ctx.closePath(); ctx.fill(); ctx.stroke(); // Rumpf, S-Hals und Kopf als eine Fläche
      ctx.fillStyle = '#e6ebef';
      ctx.beginPath(); ctx.moveTo(-6, -3);
      ctx.quadraticCurveTo(-11, -10 + f * 0.3, -20, -12 + f * 1.1);
      ctx.lineTo(-28, -9 + f * 1.4); ctx.lineTo(-23, -5 + f * 1.2); ctx.lineTo(-20, -5 + f * 0.9);
      ctx.quadraticCurveTo(-9, 3, 5, 1); ctx.closePath(); ctx.fill(); ctx.stroke();    // naher Flügel überlappt den Körper in jeder Pose
      ctx.fillStyle = '#edb23f'; ctx.strokeStyle = '#a87928'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(30, -12); ctx.lineTo(43, -9); ctx.lineTo(30, -9); ctx.closePath(); ctx.fill(); ctx.stroke(); // Schnabel
      ctx.fillStyle = '#263b4c'; ctx.beginPath(); ctx.arc(27, -11, 1.1, 0, Math.PI * 2); ctx.fill(); // Auge
      break;
    }
    case 'plane': {
      ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      // Rumpf
      ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
      // Tragfläche: breite Wurzel am Rumpf, schmale Spitze nach hinten unten gepfeilt
      ctx.fillStyle = '#d9d9d9'; ctx.beginPath(); ctx.moveTo(4, 1); ctx.lineTo(-8, 1); ctx.lineTo(-20, 11); ctx.lineTo(-14, 11); ctx.closePath(); ctx.fill();
      // Seitenleitwerk hinten oben, nach hinten gepfeilt
      ctx.beginPath(); ctx.moveTo(-14, -3); ctx.lineTo(-22, -3); ctx.lineTo(-30, -15); ctx.lineTo(-25, -15); ctx.closePath(); ctx.fill();
      // Höhenleitwerk
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-27, 0); ctx.lineTo(-30, 4); ctx.lineTo(-22, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff'; for (let i = 0; i < 5; i++) ctx.fillRect(-10 + i * 6, -3, 3, 2.5);      // Fenster
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(22, -3); ctx.lineTo(27, 0); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();
      break;
    }
    case 'ufo': {
      const bob = Math.sin(g.t * 0.08) * 6;
      ctx.translate(g.x, g.y + bob);
      ctx.fillStyle = 'rgba(140,255,200,.35)'; ctx.beginPath(); ctx.ellipse(0, 2, 30, 9, 0, 0, Math.PI * 2); ctx.fill();   // Schein
      ctx.fillStyle = '#9fd3ff'; ctx.beginPath(); ctx.arc(0, -6, 11, Math.PI, 0); ctx.fill();                                 // Kuppel
      ctx.fillStyle = '#8e9aa8'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 7, 0, 0, Math.PI * 2); ctx.fill();                   // Scheibe
      for (let i = 0; i < 5; i++) { ctx.fillStyle = (Math.floor(g.t / 8) + i) % 3 === 0 ? '#ffe56b' : '#ff5a5a'; ctx.beginPath(); ctx.arc(-18 + i * 9, 2.5, 2, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#334'; ctx.beginPath(); ctx.arc(-3, -9, 1.5, 0, Math.PI * 2); ctx.arc(3, -9, 1.5, 0, Math.PI * 2); ctx.fill(); // Augen des Piloten
      break;
    }
    case 'rocket': {
      for (const q of g.trail) { ctx.fillStyle = `rgba(230,230,230,${0.5 * (1 - q.t / 50)})`; ctx.beginPath(); ctx.arc(q.x, q.y, 3 + q.t * 0.25, 0, Math.PI * 2); ctx.fill(); }
      ctx.translate(g.x, g.y); ctx.rotate(Math.atan2(g.vy, g.v * g.dir));
      ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-26 - rng.next() * 8, -4); ctx.lineTo(-26 - rng.next() * 8, 4); ctx.closePath(); ctx.fill(); // Flamme
      ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(4, -5); ctx.lineTo(-14, -5); ctx.lineTo(-14, 5); ctx.lineTo(4, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(6, -5); ctx.lineTo(6, 5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-16, -11); ctx.lineTo(-14, -5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-16, 11); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'satellite': {
      ctx.translate(g.x, g.y); ctx.rotate(Math.sin(g.t * 0.01) * 0.3);
      ctx.fillStyle = '#1d4e89'; ctx.fillRect(-34, -5, 22, 10); ctx.fillRect(12, -5, 22, 10);                  // Solarpanels
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
      for (let i = -30; i < 34; i += 5) { if (Math.abs(i + 2) < 11) continue; ctx.beginPath(); ctx.moveTo(i, -5); ctx.lineTo(i, 5); ctx.stroke(); }
      ctx.fillStyle = '#c9ccd1'; ctx.fillRect(-9, -7, 18, 14);                                               // Körper
      ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.arc(0, -12, 6, Math.PI, 0); ctx.fill();                  // Schüssel
      ctx.fillStyle = (Math.floor(g.t / 30) % 2) ? '#ff5a5a' : '#550'; ctx.beginPath(); ctx.arc(6, 5, 1.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'kite': {
      // Lenkdrachen: schlingert im Wind; die Schnur führt mit Meer zum fernen Boot (drawKiteBoats), sonst schräg nach unten aus dem Bild
      const geometry = kiteGeometry(g, sea), cut = g.cut;
      const elapsed = cut?.elapsed ?? 0, dx = cut ? (g.v + .9) * g.dir * elapsed : 0, dy = cut ? -1.7 * elapsed : 0;
      const body = cut?.body ?? geometry.body;
      const kx = body.x + dx, ky = body.y + dy;
      ctx.strokeStyle = 'rgba(60,60,80,.45)'; ctx.lineWidth = 1;
      if (!cut) {
        const c = geometry.string;
        ctx.beginPath(); ctx.moveTo(c.p0.x, c.p0.y); ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y); ctx.stroke();
      } else {
        const { upper, lower } = splitCurve(cut.curve, cut.u);
        const tangent = { x: lower.p1.x - upper.p1.x, y: lower.p1.y - upper.p1.y };
        const length = Math.hypot(tangent.x, tangent.y) || 1;
        const gapX = tangent.x / length * cut.gap / 2, gapY = tangent.y / length * cut.gap / 2;
        const paint = (c: Curve) => { ctx.beginPath(); ctx.moveTo(c.p0.x, c.p0.y); ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y); ctx.stroke(); };
        const slack = Math.min(40, elapsed) * .4;
        paint({ p0: { x: upper.p0.x + dx, y: upper.p0.y + dy }, p1: { x: upper.p1.x + dx, y: upper.p1.y + dy + slack }, p2: { x: upper.p2.x + dx - gapX, y: upper.p2.y + dy - gapY + slack } });
        if (elapsed < 40) {
          const travel = g.v * g.dir * elapsed;
          ctx.save(); ctx.globalAlpha = 1 - elapsed / 40;
          paint({ p0: { x: lower.p0.x + travel + gapX, y: lower.p0.y + gapY + slack }, p1: { x: lower.p1.x + travel, y: lower.p1.y + elapsed * .9 }, p2: { x: lower.p2.x + travel, y: lower.p2.y } });
          ctx.restore();
        }
      }
      ctx.translate(kx, ky); ctx.rotate((cut?.angle ?? geometry.angle) + (cut ? g.dir * elapsed * .006 : 0));
      // Schwanz mit Schleifen
      ctx.strokeStyle = g.col[1]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 18);
      for (let i = 1; i <= 6; i++) ctx.lineTo(Math.sin(g.t * 0.2 + i) * 6, 18 + i * 9); ctx.stroke();
      ctx.fillStyle = g.col[1]; for (let i = 1; i <= 6; i += 2) { const bx = Math.sin(g.t * 0.2 + i) * 6, by = 18 + i * 9; ctx.beginPath(); ctx.moveTo(bx - 5, by - 3); ctx.lineTo(bx + 5, by + 3); ctx.lineTo(bx + 5, by - 3); ctx.lineTo(bx - 5, by + 3); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = g.col[0]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 18); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = g.col[1]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, 18); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.stroke();
      break;
    }
    case 'meteor': {
      const ang = Math.atan2(g.vy, g.v * g.dir);
      ctx.translate(g.x, g.y); ctx.rotate(ang);
      const tail = ctx.createLinearGradient(0, 0, -90, 0);
      tail.addColorStop(0, 'rgba(255,200,120,.9)'); tail.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = tail; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(-90, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a5a3a'; ctx.beginPath(); ctx.arc(1, 0, 3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'bats': {
      // Fledermäuse: dunkle Silhouette mit hellem Rand, schnell flatternd, leicht sinusförmige Bahn
      ctx.lineJoin = 'round';
      for (let i = 0; i < g.n; i++) {
        const bx = g.x - i * 30 * g.dir + Math.sin(g.t * 0.06 + i * 2.1) * 8, by = g.y + Math.sin(g.t * 0.08 + i * 1.7) * 16 + (i % 3) * 10;
        const f = Math.sin(g.t * 0.4 + i * 1.1);     // Flügelschlag -1..1
        ctx.save(); ctx.translate(bx, by); ctx.scale(g.dir, 1);
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.quadraticCurveTo(-7, -9 - f * 5, -17, -3 - f * 9); ctx.lineTo(-13, -1 - f * 4);   // linker Flügel, Zacken
        ctx.lineTo(-9, 1 - f * 2); ctx.lineTo(-5, 1); ctx.lineTo(0, 5);
        ctx.lineTo(5, 1); ctx.lineTo(9, 1 - f * 2); ctx.lineTo(13, -1 - f * 4); ctx.lineTo(17, -3 - f * 9);
        ctx.quadraticCurveTo(7, -9 - f * 5, 0, -3); ctx.closePath();
        ctx.fillStyle = '#0a0d1e'; ctx.fill();
        ctx.strokeStyle = 'rgba(150,165,220,.55)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-2, -4); ctx.lineTo(-3, -8); ctx.lineTo(0, -5); ctx.lineTo(3, -8); ctx.lineTo(2, -4); ctx.closePath(); ctx.fillStyle = '#0a0d1e'; ctx.fill();   // Ohren
        ctx.restore();
      }
      break;
    }
    default: { const _exhaustive: never = g; void _exhaustive; }
    }
    ctx.restore();
  }
}
export function drawSeaGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], far: boolean): void {
  for (const g of gimmicks) {
    if (!inLayer(g, 'sea')) continue;
    ctx.save();
    switch (g.type) {
    case 'cruise': {
      if (!far) break;
      if (!g.sinking) {
        ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
        drawCruiseArtwork(ctx, g);
      } else {
        // This pass follows the sea fill. Clip to the original hull waterline before translating fragments downward.
        ctx.beginPath(); ctx.rect(g.x - 300, g.y - 1000, 600, 1010); ctx.clip();
        ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
        const elapsed = g.sinking.elapsed, split = Math.min(1, elapsed / 35);
        const drop = elapsed * .08 + Math.max(0, elapsed - 35) * .95;
        for (const side of [-1, 1]) {
          ctx.save(); ctx.translate(side * split * 14, drop); ctx.rotate(side * split * .22);
          ctx.beginPath(); ctx.rect(side < 0 ? -150 : 0, -150, 150, 300); ctx.clip();
          drawCruiseArtwork(ctx, g); ctx.restore();
        }
      }
      break;
    }
    case 'whale': {
      if (!far) break;
      // Wal am Horizont: Rücken hebt sich, Fontäne, Fluke beim Abtauchen
      const up = g.t < 60 ? g.t / 60 : g.t < 200 ? 1 : Math.max(0, 1 - (g.t - 200) / 60);
      ctx.translate(g.x, g.y);
      ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.ellipse(0, 4 - up * 6, 42, 10 * up + 1, 0, Math.PI, Math.PI * 2); ctx.fill();   // Rücken
      ctx.fillStyle = '#2d3a52'; ctx.beginPath(); ctx.moveTo(-6, 2 - up * 6); ctx.lineTo(2, -4 - up * 8); ctx.lineTo(8, 2 - up * 6); ctx.closePath(); ctx.fill();   // Finne
      if (g.t > 200 && g.t < 260) { const f = (g.t - 200) / 60, fh = Math.sin(f * Math.PI) * 14; ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.moveTo(-48, 4); ctx.lineTo(-58, 4 - fh); ctx.lineTo(-50, 2 - fh * 0.6); ctx.lineTo(-40, 4 - fh); ctx.closePath(); ctx.fill(); }   // Fluke
      break;
    }
    case 'dolphin': {
      if (far) break;
      // Delfin: mehrere Bögen hintereinander, ein Stück vorwärts pro Sprung
      const ph = (g.t % 80) / 70, vis = (g.t % 80) < 70;
      if (vis) {
        const h = Math.sin(Math.min(1, ph) * Math.PI) * 48;
        ctx.translate(g.x + (ph - 0.5) * 60 * g.dir, g.y - h); ctx.scale(g.dir, 1); ctx.rotate((ph - 0.5) * 2.2);
        ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.ellipse(0, 0, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d8e2ec'; ctx.beginPath(); ctx.ellipse(2, 3, 16, 3.5, 0, 0, Math.PI * 2); ctx.fill();                  // heller Bauch
        ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.moveTo(-18, -1); ctx.lineTo(-30, -9); ctx.lineTo(-30, 7); ctx.closePath(); ctx.fill();   // Fluke
        ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(4, -14); ctx.lineTo(8, -6); ctx.closePath(); ctx.fill();              // Rückenflosse
        ctx.beginPath(); ctx.moveTo(22, -1); ctx.lineTo(30, 1); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();               // Schnauze
        ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(14, -2, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'sail': {
      if (far) break;
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.05) * 2); ctx.scale(g.dir * g.size, g.size); ctx.rotate(Math.sin(g.t * 0.05) * 0.05);
      ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.lineTo(18, 10); ctx.lineTo(-20, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a2a12'; ctx.fillRect(-1, -34, 2, 34);
      ctx.fillStyle = g.sail; ctx.beginPath(); ctx.moveTo(1, -34); ctx.lineTo(22, -4); ctx.lineTo(1, -4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = g.sail === '#ffffff' ? '#ff5a5a' : '#ffffff'; ctx.beginPath(); ctx.moveTo(-1, -30); ctx.lineTo(-16, -6); ctx.lineTo(-1, -6); ctx.closePath(); ctx.fill();
      break;
    }
    case 'row': {
      if (far) break;
      // Ruderboot mit Ruderer
      ctx.translate(g.x, g.y + Math.sin(g.t * 0.08) * 1.5); ctx.scale(g.dir, 1);
      const stroke = Math.sin(g.t * 0.08);
      ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(-14 - stroke * 10, 8); ctx.moveTo(6, 0); ctx.lineTo(-6 - stroke * 10, 8); ctx.stroke();   // Ruder
      ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-22, -2); ctx.lineTo(22, -2); ctx.lineTo(16, 7); ctx.lineTo(-16, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffcc66'; ctx.beginPath(); ctx.arc(2 - stroke * 3, -13, 4, 0, Math.PI * 2); ctx.fill();                                   // Kopf
      ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.moveTo(-4 - stroke * 3, -9); ctx.lineTo(8 - stroke * 3, -9); ctx.lineTo(10, -2); ctx.lineTo(-6, -2); ctx.closePath(); ctx.fill(); // Körper
      if (g.wave! > 0) { ctx.strokeStyle = '#ffcc66'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(6, -8); ctx.lineTo(12 + Math.sin(g.t * 0.5) * 4, -20); ctx.stroke(); }   // winkt
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-28, 9); ctx.lineTo(-40, 11); ctx.stroke();   // Kielwasser
      break;
    }
    case 'fish': {
      if (far) break;
      const p = Math.min(1, g.t / 60), h = Math.sin(p * Math.PI) * 55;
      ctx.translate(g.x + (p - 0.5) * 50, g.y - h); ctx.rotate((p - 0.5) * 2.4);
      ctx.fillStyle = '#5fd0ff'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-22, -7); ctx.lineTo(-22, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(7, -2, 1.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: { const _exhaustive: never = g; void _exhaustive; }
    }
    ctx.restore();
  }
}
export function drawSandGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], env: SandEnv): void {
  const { frame } = env;
  for (const g of gimmicks) {
    if (!inLayer(g, 'sand')) continue;
    switch (g.type) {
    case 'partyCrab':
    case 'crab': {
      const moving = g.type === 'partyCrab' || Math.sin(g.t * 0.05) > -0.2;
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 6, 16, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {           // Beine (seitlich trippelnd)
        const ph = moving ? Math.sin(g.t * 0.6 + i * 1.5) * 3 : 0, lx = -9 + i * 6;
        ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx - 6, 8 + ph); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx + 6, 8 - ph); ctx.stroke();
      }
      ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 8, 0, 0, Math.PI * 2); ctx.fill();
      const pinch = g.scare! > 0 ? -0.9 + Math.sin(g.t * 0.6) * 0.3 : Math.sin(g.t * 0.15) * 0.3;   // erschreckt: Scheren hoch
      for (const sd of [-1, 1]) {             // Scheren
        ctx.save(); ctx.translate(sd * 16, g.scare! > 0 ? -10 : -4); ctx.rotate(sd * (-0.6 + pinch));
        ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.ellipse(0, 0, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f4d58a'; ctx.beginPath(); ctx.moveTo(sd * 3, -1); ctx.lineTo(sd * 7, -3); ctx.lineTo(sd * 5, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-4, -8, 2.5, 0, Math.PI * 2); ctx.arc(4, -8, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-4, -8, 1.2, 0, Math.PI * 2); ctx.arc(4, -8, 1.2, 0, Math.PI * 2); ctx.fill();
      if (g.type === 'partyCrab') {
        ctx.fillStyle = '#b282ce'; ctx.beginPath(); ctx.moveTo(-8, -12); ctx.lineTo(0, -33); ctx.lineTo(8, -12); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#f3d46d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-5, -20); ctx.lineTo(4, -23); ctx.moveTo(-3, -27); ctx.lineTo(1, -29); ctx.stroke();
        ctx.fillStyle = '#f3d46d'; ctx.beginPath(); ctx.arc(0, -34, 2.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore(); continue;
    }
    case 'turtle': {
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 7, 20, 4, 0, 0, Math.PI * 2); ctx.fill();
      const pad = Math.sin(g.t * 0.08) * 4;
      ctx.fillStyle = '#5f8f4a';             // Flossen & Kopf
      ctx.beginPath(); ctx.ellipse(-12, 4 + pad * 0.3, 7, 3, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, 4 - pad * 0.3, 7, 3, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(20, -1 + pad * 0.2, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(23, -2 + pad * 0.2, 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3e6b2f'; ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, Math.PI, Math.PI * 2); ctx.fill();   // Panzer
      ctx.fillStyle = '#2f5223'; ctx.fillRect(-17, -1, 34, 3);
      ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
      for (const [hx, hy] of [[-7, -4], [0, -6], [7, -4]]) { ctx.beginPath(); ctx.arc(hx, hy, 3, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore(); continue;
    }
    case 'hedgehog': {
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 7, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
      const pad = Math.sin(g.t * 0.2) * 2;
      ctx.fillStyle = '#c9a07a';              // Füße, Schnauze
      ctx.beginPath(); ctx.ellipse(-8 + pad, 6, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(8 - pad, 6, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(17, 1, 8, 5.5, 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4a3322'; ctx.beginPath(); ctx.ellipse(0, -1, 16, 11, 0, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();   // Stachelkleid
      ctx.strokeStyle = '#2b1d12'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) { const a = Math.PI * (1.05 + i * 0.11); ctx.beginPath(); ctx.moveTo(Math.cos(a) * 12, -1 + Math.sin(a) * 8); ctx.lineTo(Math.cos(a) * 19, -1 + Math.sin(a) * 14); ctx.stroke(); }
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(22, -1, 1.2, 0, Math.PI * 2); ctx.arc(24.5, 2, 1.6, 0, Math.PI * 2); ctx.fill();   // Auge, Nase
      ctx.restore(); continue;
    }
    case 'bunny': {
      const walk = Math.sin(g.t * 0.12);
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 5, 22, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e2d9cb';
      for (const x of [-9, 10]) { ctx.beginPath(); ctx.ellipse(x + walk * (x < 0 ? 2 : -2), 3, 7, 3, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#f4eee4'; ctx.beginPath(); ctx.ellipse(-3, -7, 16, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-19, -8, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(13, -15, 9, 8, 0, 0, Math.PI * 2); ctx.fill();
      for (const [x, angle] of [[8, -0.2], [15, 0.15]]) {
        ctx.fillStyle = '#f4eee4'; ctx.beginPath(); ctx.ellipse(x, -28, 3.6, 11, angle, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e7b7b1'; ctx.beginPath(); ctx.ellipse(x, -29, 1.6, 7, angle, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#514944'; ctx.beginPath(); ctx.arc(16, -17, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ca9993'; ctx.beginPath(); ctx.arc(22, -13, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore(); continue;
    }
    case 'snowman': {
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.globalAlpha = Math.max(0, Math.min(1, (3000 - g.t) / 60));
      ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 4, 23, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#806149'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * 8, -24); ctx.lineTo(side * 29, -29); ctx.lineTo(side * 31, -34); ctx.moveTo(side * 24, -28); ctx.lineTo(side * 30, -24); ctx.stroke(); }
      ctx.fillStyle = '#f2f5f0'; ctx.strokeStyle = '#d0dfdf'; ctx.lineWidth = 1;
      for (const [y, rx, ry] of [[-7, 17, 14], [-22, 12, 11], [-36, 9, 8]]) { ctx.beginPath(); ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#b94648'; ctx.fillRect(-10, -31, 20, 4); ctx.fillRect(5, -28, 4, 12);
      ctx.fillStyle = '#424b50'; ctx.fillRect(-9, -54, 18, 11); ctx.fillRect(-13, -44, 26, 3);
      ctx.fillStyle = '#bc5552'; ctx.fillRect(-9, -47, 18, 3);
      ctx.fillStyle = '#34464d';
      for (const [x, y] of [[-3, -37], [3, -37], [0, -22], [0, -16], [0, -6]]) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#dd943e'; ctx.beginPath(); ctx.moveTo(0, -35); ctx.lineTo(12, -33); ctx.lineTo(0, -32); ctx.closePath(); ctx.fill();
      ctx.restore(); continue;
    }
    case 'pumpkins': {
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.globalAlpha = Math.min(1, Math.max(0, (60 * 50 - g.t) / 60));
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 3, 38, 5, 0, 0, Math.PI * 2); ctx.fill();
      for (const [x, y, size] of [[-23, -7, 0.7], [21, -8, 0.8], [-1, -12, 1]]) {
        ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
        ctx.fillStyle = '#c65d1b'; ctx.beginPath(); ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ee8c25'; ctx.beginPath(); ctx.ellipse(-6, 0, 8, 12, 0, 0, Math.PI * 2); ctx.ellipse(6, 0, 8, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f8a438'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#526537'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(-3, -18, 2, -19); ctx.stroke();
        ctx.fillStyle = '#63351e';
        for (const eye of [-6, 6]) { ctx.beginPath(); ctx.moveTo(eye, -6); ctx.lineTo(eye - 3, -1); ctx.lineTo(eye + 3, -1); ctx.closePath(); ctx.fill(); }
        ctx.beginPath(); ctx.moveTo(-8, 3); ctx.lineTo(-3, 5); ctx.lineTo(0, 3); ctx.lineTo(3, 5); ctx.lineTo(8, 3); ctx.quadraticCurveTo(0, 14, -8, 3); ctx.fill();
        ctx.restore();
      }
      ctx.restore(); continue;
    }
    case 'castle': {
      const f = Math.min(1, g.fall / 30), k = 1 - f * 0.85;   // eingestürzt: flach
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.globalAlpha = g.t > 60 * 50 - 60 ? Math.max(0, (60 * 50 - g.t) / 60) : 1;
      ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 2, 40, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d9b36a';
      ctx.fillRect(-34, -14 * k, 68, 14 * k);                                     // Mauer
      for (const tx of [-24, 24]) { ctx.fillRect(tx - 10, -34 * k, 20, 34 * k); for (let i = 0; i < 3; i++) ctx.fillRect(tx - 10 + i * 8, -40 * k, 4, 6 * k); }   // Türme mit Zinnen
      ctx.fillRect(-8, -26 * k, 16, 26 * k);
      ctx.fillStyle = '#b8903f'; ctx.fillRect(-3, -10 * k, 6, 10 * k);           // Tor
      ctx.strokeStyle = 'rgba(120,80,20,.35)'; ctx.lineWidth = 1; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-34, -3 - i * 3 * k); ctx.lineTo(34, -3 - i * 3 * k); ctx.stroke(); }
      if (f < 1) { ctx.strokeStyle = '#5a4634'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -26 * k); ctx.lineTo(0, -40 * k); ctx.stroke(); ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(0, -40 * k); ctx.lineTo(8 + Math.sin(frame * 0.1) * 2, -37 * k); ctx.lineTo(0, -34 * k); ctx.closePath(); ctx.fill(); }
      ctx.restore(); continue;
    }
    case 'seal': {
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
      const awake = g.snort > 0 || g.t > 60 * 40;
      const breath = Math.sin(g.t * 0.04) * 1.5, lift = g.snort > 0 ? Math.sin((40 - g.snort) / 40 * Math.PI) * 10 : 0;
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 8, 34, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8c8578'; ctx.beginPath(); ctx.ellipse(-6, 0, 30, 11 + breath * 0.5, 0, 0, Math.PI * 2); ctx.fill();          // Körper
      ctx.beginPath(); ctx.moveTo(-32, 2); ctx.lineTo(-44, -6); ctx.lineTo(-40, 6); ctx.closePath(); ctx.fill();                        // Hinterflossen
      ctx.beginPath(); ctx.ellipse(2, 7, 8, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();                                                       // Vorderflosse
      ctx.fillStyle = '#9a9386'; ctx.beginPath(); ctx.ellipse(20, -4 - lift, 11, 9, 0, 0, Math.PI * 2); ctx.fill();                      // Kopf
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(29, -5 - lift, 1.8, 0, Math.PI * 2); ctx.fill();                                   // Nase
      if (awake) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(22, -7 - lift, 1.6, 0, Math.PI * 2); ctx.fill(); }            // Auge auf
      else { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(22, -7, 2.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }   // Auge zu
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; for (const wy of [-3, -1, 1]) { ctx.beginPath(); ctx.moveTo(26, wy - lift); ctx.lineTo(34, wy - 1 - lift); ctx.stroke(); }   // Schnurrhaare
      if (!awake) { ctx.scale(g.dir, 1); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = 'bold 11px system-ui, sans-serif'; const z = (g.t * 0.03) % 1; ctx.globalAlpha = 1 - z; ctx.fillText('z', g.dir * 24 + z * 10, -16 - z * 16); ctx.font = 'bold 8px system-ui, sans-serif'; ctx.fillText('z', g.dir * 30 + z * 10, -24 - z * 16); }   // schnarcht
      ctx.restore(); continue;
    }
    case 'worm': {
    // auftauchen (0-60), umschauen (60-180), abtauchen (180-240)
    const up = g.t < 60 ? g.t / 60 : g.t < 180 ? 1 : 1 - (g.t - 180) / 60;
    const h = up * 44;
    ctx.save();
    ctx.beginPath(); ctx.rect(g.x - 40, g.y - 70, 80, 70); ctx.clip();   // nur über dem Sandloch sichtbar
    ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.beginPath(); ctx.ellipse(g.x, g.y, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
    const lean = Math.sin(g.t * 0.06) * 8 * (g.t > 60 && g.t < 180 ? 1 : 0.3);
    ctx.strokeStyle = '#d08a5a'; ctx.lineWidth = 16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(g.x, g.y + 10); ctx.quadraticCurveTo(g.x - lean, g.y - h * 0.5, g.x + lean, g.y - h); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) { const yy = g.y - h * i / 4; ctx.beginPath(); ctx.moveTo(g.x - 7, yy); ctx.lineTo(g.x + 7, yy); ctx.stroke(); }
    if (h > 20) {
      const hx = g.x + lean, hy = g.y - h;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx - 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.arc(hx + 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; const look = Math.sin(g.t * 0.04) * 1.5;
      ctx.beginPath(); ctx.arc(hx - 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.arc(hx + 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    break;
    }
    default: { const _exhaustive: never = g; void _exhaustive; }
    }
  }
}

/** Original ship artwork, also used by each clipped breakup fragment. */
function drawCruiseArtwork(ctx: CanvasRenderingContext2D, g: Extract<Gimmick, { type: 'cruise' }>): void {
  ctx.fillStyle = '#1d3b6e'; ctx.beginPath(); ctx.moveTo(-90, 0); ctx.lineTo(96, 0); ctx.lineTo(84, 10); ctx.lineTo(-84, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-80, -12, 160, 12); ctx.fillRect(-66, -24, 130, 12); ctx.fillRect(-50, -34, 90, 10);
  ctx.fillStyle = '#e63946'; ctx.fillRect(-90, 0, 186, 2.5);
  ctx.fillStyle = '#333'; ctx.fillRect(-20, -46, 10, 12); ctx.fillRect(4, -46, 10, 12);
  ctx.fillStyle = '#8aa4c4';
  for (let r = 0; r < 3; r++) for (let i = 0; i < [18, 14, 9][r]; i++) ctx.fillRect(-74 + i * 9 + r * 8, -9 - r * 11, 4, 4);
  // Rauch
  ctx.fillStyle = 'rgba(200,200,200,.35)';
  for (let i = 0; i < 4; i++) { const p = ((g.t * 0.02) + i * 0.25) % 1; ctx.beginPath(); ctx.arc(-15 - p * 30 * g.dir * g.dir, -50 - p * 25, 3 + p * 6, 0, Math.PI * 2); ctx.fill(); }
}
