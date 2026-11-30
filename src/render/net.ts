import { GROUND, NET_TOP, NET_X } from '../config/constants';
import type { Shadow } from './daytime';

export function drawNet(ctx: CanvasRenderingContext2D, shadow: Shadow | null, onlyPost: boolean, netTop = NET_TOP): void {
  // Netz: Schatten der gesamten Netzfläche (schräg nach links, mit Maschen), dann Mast + Netzstreifen
  if (shadow && !onlyPost) {
    const h = GROUND - netTop, sx = -0.95 * shadow.sx, sy = 0.16 * shadow.sy;   // Schattenrichtung und -länge je Sonnenstand (Mittag: Sonne oben rechts)
    const side = sx < 0 ? 1 : -1;                                // Versatz der Netzränder zur Mastseite
    const NET_H = Math.round(h * 0.4);                             // Netz hängt nur im oberen Teil (1 m von 2,55 m)
    const kLo = (h - NET_H) / h;                                   // Anteil des Mastschattens, ab dem die Netzfläche beginnt
    const tipX = NET_X + h * sx, tipY = GROUND + h * sy;           // Schatten der Netzoberkante
    const Y_FAR = 474;                                             // Fuß des hinteren Mastes (an der Wasserlinie, vom vorderen verdeckt)
    const dz = Y_FAR - GROUND;                                     // Netz läuft vom vorderen Mast nach hinten (negativ = nach oben im Bild)
    const loX = NET_X + (tipX - NET_X) * kLo, loY = GROUND + (tipY - GROUND) * kLo;   // Schatten der Netzunterkante
    ctx.lineCap = 'butt';
    // Schatten des hinteren Mastes (gleiche Richtung, etwas schwächer)
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(NET_X, Y_FAR); ctx.lineTo(tipX, tipY + dz); ctx.stroke();
    // Netzfläche zwischen den beiden Masten: nur zwischen Unter- und Oberkante des Netzes
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(loX - 3 * side, loY); ctx.lineTo(tipX - 3 * side, tipY);
    ctx.lineTo(tipX - 3 * side, tipY + dz); ctx.lineTo(loX - 3 * side, loY + dz); ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.07)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.13)'; ctx.lineWidth = 1;
    for (let d = 0; d >= dz; d -= 5) { ctx.beginPath(); ctx.moveTo(loX, loY + d); ctx.lineTo(tipX, tipY + d); ctx.stroke(); }
    for (let k = kLo; k <= 1.001; k += 0.045) {
      const x = NET_X + (tipX - NET_X) * k, y = GROUND + (tipY - GROUND) * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + dz); ctx.stroke();
    }
    // Spannbänder oben/unten
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(tipX - side, tipY); ctx.lineTo(tipX - side, tipY + dz); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(loX - side, loY); ctx.lineTo(loX - side, loY + dz); ctx.stroke();
    ctx.restore();
    // Schatten des vorderen Mastes (volle Länge)
    ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(NET_X, GROUND); ctx.lineTo(tipX, tipY); ctx.stroke();
  }
  const NET_BOTTOM = netTop + Math.round((GROUND - netTop) * 0.4);   // Netzunterkante (Netz selbst ist aus dieser Perspektive verdeckt)
  // Mast: Aluminium mit Lichtkante, Fußplatte, Kappe
  const postG = ctx.createLinearGradient(NET_X - 6, 0, NET_X + 6, 0);
  postG.addColorStop(0, '#5f6670'); postG.addColorStop(0.35, '#d7dbe0'); postG.addColorStop(0.6, '#aeb5bd'); postG.addColorStop(1, '#545a62');
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, netTop, 12, GROUND - netTop);
  ctx.fillStyle = '#3f444b'; ctx.beginPath(); ctx.ellipse(NET_X, GROUND, 16, 5, 0, 0, Math.PI * 2); ctx.fill();   // Fußplatte
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 9, GROUND - 6, 18, 6);                                           // Fußmanschette
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, netTop - 6, 12, 8);                                            // Mast endet oben silbern
  ctx.fillStyle = '#c9ced4'; ctx.fillRect(NET_X - 6, netTop - 7, 12, 2);                                          // Stirnkante
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, netTop + 6, 12, 3);                                          // Spannband oben (schmal, nur Mastbreite)
  ctx.fillStyle = '#e63946'; ctx.fillRect(NET_X - 6, netTop + 9, 12, 1);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, NET_BOTTOM - 3, 12, 2.5);                                    // Spannband an der Netzunterkante
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, NET_BOTTOM + 1, 14, 3);                                       // Schelle
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, GROUND - 60, 14, 3);                                          // Schelle unten
}
