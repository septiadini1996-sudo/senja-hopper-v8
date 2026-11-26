// screens.js — every menu screen (title, morning board, hangar, controls, challenges,
// pilot stats, settings, how to play), the pause overlay and the delivery receipt, plus
// the action handler every drawn button routes through. Buttons are registered while
// drawing (see render.js) and fired on pointerdown by main.js.

import { W, H, INK, PAPER, GOLD, RED, DEEP, roundRect, txt, chip, button, panel, drawBackdrop, drawPlane } from './render.js';
import { formatRp, formatTime } from './flight.js';
import { makeBoard, CHALLENGES, UPGRADE_PRICES } from './world.js';
import { ISLANDS, freshSave, storeSave, clearSave } from './save.js';
import { t, setLanguage } from './strings.js';

export function ensureBoard(g) {
  const key = `${g.save.day}:${g.save.islandIndex}:${g.save.language}:${g.save.season}`;
  if (g.boardKey !== key) {
    g.boardKey = key;
    g.board = makeBoard(g.save, g.save.language);
  }
}

function wrap(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const probe = line ? `${line} ${w}` : w;
    if (ctx.measureText(probe).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = probe;
  }
  if (line) lines.push(line);
  return lines;
}

function header(g, titleKey) {
  drawBackdrop(g.ctx, { flown: g.time * 24, time: g.time });
  button(g, 'back', 24, 20, 132, 46, t('back'), { size: 18 });
  txt(g.ctx, t(titleKey), W / 2, 46, { size: 42, color: INK, align: 'center', font: 'Georgia, serif' });
}

function toast(g) {
  if (g.toast && g.time < g.toast.until) {
    const w = 380;
    chip(g.ctx, W / 2 - w / 2, 648, w, 42, 'rgba(38,96,42,0.9)');
    txt(g.ctx, g.toast.text, W / 2, 670, { size: 18, color: PAPER, align: 'center' });
  }
}

// ---------------------------------------------------------------------------
export function drawTitle(g) {
  const { ctx, save } = g;
  drawBackdrop(ctx, { flown: g.time * 24, time: g.time });
  // The animated plane rides a band across the middle-left: clear of the title text
  // above it, the menu column to the right and the chips along the bottom.
  const px = 380 + Math.sin(g.time * 0.33) * 285;
  const py = 356 + Math.sin(g.time * 0.85) * 20;
  drawPlane(ctx, px, py, { bank: Math.sin(g.time * 0.33 + 0.6) * 20, scale: 0.95 });

  txt(ctx, t('game_title'), 56, 88, { size: 63, color: INK, font: 'Georgia, serif' });
  txt(ctx, t('game_subtitle'), 58, 134, { size: 18, color: 'rgba(43,28,16,0.8)' });

  chip(ctx, 928, 24, 296, 44);
  txt(ctx, `${formatRp(save.saldo)} · ${t('day_label', { day: save.day })}`, 1076, 47, { size: 18, color: PAPER, align: 'center' });

  const items = [
    ['new-game', t('new_game')],
    ['continue', t('continue')],
    ['go-board', t('morning_board')],
    ['go-hangar', t('hangar')],
    ['go-controls', t('controls')],
    ['go-challenges', t('challenges')],
    ['go-stats', t('pilot_stats')],
    ['go-settings', t('settings')],
    ['go-howto', t('how_to_play')],
  ];
  items.forEach(([id, label], i) => {
    button(g, id, 856, 148 + i * 57, 368, 48, label, { fill: i === 0 ? '#a34d0f' : '#8a3b12' });
  });

  chip(ctx, 40, 606, 300, 34);
  txt(ctx, `${t('controls')}: ${t('scheme_' + g.input.scheme)}`, 52, 624, { size: 15, color: PAPER });
  const nextIsland = ISLANDS[save.islandIndex + 1];
  const objective = save.stamps.length >= ISLANDS.length ? t('all_stamps')
    : nextIsland ? t('next_objective', { island: nextIsland }) : t('all_stamps');
  chip(ctx, 40, 652, 560, 38);
  txt(ctx, objective, 52, 672, { size: 17, color: GOLD });
  toast(g);
}

// ---------------------------------------------------------------------------
export function drawBoard(g) {
  const { ctx, save } = g;
  ensureBoard(g);
  header(g, 'morning_board');
  txt(ctx, t('board_intro'), W / 2, 96, { size: 19, color: 'rgba(43,28,16,0.85)', align: 'center', weight: 'normal' });
  g.board.forEach((job, i) => {
    const x = 40 + i * 408;
    const y = 128;
    const w = 384;
    const h = 396;
    panel(ctx, x, y, w, h, i === 0 ? 'rgba(255,246,227,0.98)' : 'rgba(255,246,227,0.92)');
    txt(ctx, t('from_to', { from: job.fromName, to: job.toName }), x + 24, y + 38, { size: 26, color: INK });
    ctx.font = 'normal 17px system-ui, sans-serif';
    const cargoLines = wrap(ctx, `${job.customer} · ${job.cargo}`, w - 48);
    cargoLines.slice(0, 3).forEach((line, li) => {
      txt(ctx, line, x + 24, y + 76 + li * 24, { size: 17, color: 'rgba(43,28,16,0.85)', weight: 'normal' });
    });
    const rows = [
      [t('pay'), formatRp(job.pay)],
      [t('distance'), `${job.routeKm.toFixed(1)} KM`],
      [t('rings'), String(job.rings)],
      [t('weather'), t('season_' + job.weather)],
    ];
    rows.forEach(([k, v], ri) => {
      const ry = y + 178 + ri * 42;
      txt(ctx, k, x + 24, ry, { size: 16, color: 'rgba(43,28,16,0.6)' });
      txt(ctx, v, x + w - 24, ry, { size: 20, color: INK, align: 'right' });
    });
    if (save.stamps.includes(job.toName)) {
      txt(ctx, t('fly_again_note'), x + 24, y + 356, { size: 14, color: 'rgba(43,28,16,0.6)', weight: 'normal' });
    }
    button(g, `fly-${i}`, x + 24, y + h - 62, w - 48, 46, t('fly_this_ticket'), { size: 19 });
  });

  // Route stamps strip.
  chip(ctx, 40, 556, 1200, 128, 'rgba(34,32,28,0.55)');
  txt(ctx, t('route_stamps'), 64, 584, { size: 15, color: PAPER });
  ISLANDS.forEach((name, i) => {
    const cx = 116 + i * 146;
    const cy = 632;
    const earned = save.stamps.includes(name);
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fillStyle = earned ? GOLD : 'rgba(255,246,227,0.25)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = earned ? '#a34d0f' : 'rgba(255,246,227,0.5)';
    ctx.stroke();
    txt(ctx, name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase(), cx, cy + 1, { size: 17, color: earned ? INK : 'rgba(255,246,227,0.6)', align: 'center' });
    txt(ctx, name, cx, cy + 48, { size: 12.5, color: PAPER, align: 'center' });
  });
  toast(g);
}

// ---------------------------------------------------------------------------
export function drawHangar(g) {
  const { ctx, save } = g;
  header(g, 'hangar');
  chip(ctx, 972, 20, 252, 46);
  txt(ctx, `${t('saldo')} ${formatRp(save.saldo)}`, 1098, 44, { size: 18, color: PAPER, align: 'center' });
  const parts = [
    ['engine', t('engine'), t('engine_blurb')],
    ['tank', t('fuel_tank'), t('tank_blurb')],
    ['hull', t('hull'), t('hull_blurb')],
  ];
  parts.forEach(([part, name, blurb], i) => {
    const x = 40 + i * 408;
    const y = 150;
    const w = 384;
    const h = 330;
    panel(ctx, x, y, w, h);
    txt(ctx, name, x + 24, y + 42, { size: 25, color: INK });
    ctx.font = 'normal 16px system-ui, sans-serif';
    wrap(ctx, blurb, w - 48).forEach((line, li) => txt(ctx, line, x + 24, y + 80 + li * 23, { size: 16, color: 'rgba(43,28,16,0.8)', weight: 'normal' }));
    const level = save.upgrades[part];
    for (let p = 0; p < 3; p++) {
      roundRect(ctx, x + 24 + p * 62, y + 150, 52, 20, 9);
      ctx.fillStyle = p < level ? GOLD : 'rgba(43,28,16,0.18)';
      ctx.fill();
    }
    txt(ctx, t('level', { n: level }), x + 224, y + 161, { size: 17, color: INK });
    const price = UPGRADE_PRICES[part][level + 1];
    if (price === undefined) {
      txt(ctx, t('maxed'), x + w / 2, y + 268, { size: 20, color: 'rgba(43,28,16,0.55)', align: 'center' });
    } else {
      txt(ctx, formatRp(price), x + w / 2, y + 226, { size: 23, color: INK, align: 'center' });
      const afford = save.saldo >= price;
      button(g, `buy-${part}`, x + 24, y + h - 66, w - 48, 48, afford ? t('buy') : t('not_enough'), { disabled: !afford });
    }
  });
  toast(g);
}

// ---------------------------------------------------------------------------
function schemeIcon(ctx, scheme, cx, cy) {
  ctx.strokeStyle = 'rgba(255,246,227,0.9)';
  ctx.fillStyle = 'rgba(255,246,227,0.9)';
  ctx.lineWidth = 3;
  if (scheme === 'keyboard') {
    for (const [dx, dy] of [[-38, 10], [0, -22], [38, 10]]) roundRect(ctx, cx + dx - 16, cy + dy - 14, 32, 28, 5), ctx.stroke();
    roundRect(ctx, cx - 38, cy + 28, 76, 16, 5);
    ctx.stroke();
  } else if (scheme === 'joystick') {
    ctx.beginPath();
    ctx.ellipse(cx, cy + 26, 44, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy + 24);
    ctx.lineTo(cx + 14, cy - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 16, cy - 24, 11, 0, Math.PI * 2);
    ctx.fill();
  } else if (scheme === 'touch') {
    roundRect(ctx, cx - 34, cy - 30, 68, 60, 10);
    ctx.stroke();
    for (const [dx, dy, rot] of [[0, -16, 0], [0, 16, Math.PI], [-16, 0, -Math.PI / 2], [16, 0, Math.PI / 2]]) {
      ctx.save();
      ctx.translate(cx + dx, cy + dy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(-5, 4);
      ctx.lineTo(5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else {
    roundRect(ctx, cx - 20, cy - 36, 40, 72, 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + 22, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawControls(g) {
  const { ctx } = g;
  header(g, 'controls');
  txt(ctx, t('controls_intro'), W / 2, 96, { size: 18, color: 'rgba(43,28,16,0.85)', align: 'center', weight: 'normal' });
  const schemes = ['keyboard', 'joystick', 'touch', 'gyro'];
  schemes.forEach((scheme, i) => {
    const x = 32 + i * 308;
    const y = 128;
    const w = 292;
    const h = 470;
    const active = g.input.scheme === scheme;
    panel(ctx, x, y, w, h, active ? 'rgba(64,52,38,0.97)' : 'rgba(52,46,40,0.94)');
    txt(ctx, t('scheme_' + scheme), x + w / 2, y + 36, { size: 24, color: GOLD, align: 'center' });
    ctx.font = 'normal 15.5px system-ui, sans-serif';
    wrap(ctx, t(scheme + '_blurb'), w - 40).slice(0, 5).forEach((line, li) => {
      txt(ctx, line, x + 20, y + 76 + li * 22, { size: 15.5, color: 'rgba(255,246,227,0.9)', weight: 'normal' });
    });
    if (scheme === 'keyboard' && g.coarsePointer) {
      txt(ctx, t('keyboard_note_touch'), x + w / 2, y + 196, { size: 13.5, color: GOLD, align: 'center' });
    }
    schemeIcon(ctx, scheme, x + w / 2, y + (scheme === 'gyro' ? 238 : 268));
    if (scheme === 'gyro') {
      const status = g.input.gyro.status;
      const statusLabel = status === 'live' ? t('gyro_live') : status === 'denied' ? t('gyro_denied')
        : status === 'unsupported' ? t('gyro_unsupported') : t('tap_to_enable_motion');
      button(g, 'gyro-enable', x + 20, y + 288, w - 40, 38, statusLabel, { size: 13.5, fill: '#6a4a1f' });
      const sens = g.input.gyro.sensitivityName ?? 'std';
      ['calm', 'std', 'hot'].forEach((sname, si) => {
        button(g, `sens-${sname}`, x + 20 + si * 86, y + 334, 80, 30, t(sname), { size: 13.5, fill: sens === sname ? '#a34d0f' : '#5a4632' });
      });
      button(g, 'gyro-calibrate', x + 20, y + 368, w - 40, 32, t('calibrate'), { size: 14, fill: '#5a4632' });
    }
    button(g, `scheme-${scheme}`, x + 20, y + h - 56, w - 40, 44, active ? t('in_use') : t('use_this'), { size: 17, disabled: active, fill: '#a34d0f' });
  });
  toast(g);
}

// ---------------------------------------------------------------------------
export function drawChallenges(g) {
  const { ctx, save } = g;
  header(g, 'challenges');
  txt(ctx, t('challenges_intro'), W / 2, 96, { size: 18, color: 'rgba(43,28,16,0.85)', align: 'center', weight: 'normal' });
  CHALLENGES.forEach((ch, i) => {
    const y = 140 + i * 82;
    panel(ctx, 190, y, 900, 68);
    txt(ctx, ch.name[g.save.language] ?? ch.name.en, 220, y + 24, { size: 20, color: INK });
    txt(ctx, ch.desc[g.save.language] ?? ch.desc.en, 220, y + 50, { size: 15.5, color: 'rgba(43,28,16,0.7)', weight: 'normal' });
    txt(ctx, formatRp(ch.bonus), 1060, y + 24, { size: 19, color: INK, align: 'right' });
    if (save.challengesDone.includes(ch.id)) {
      chip(ctx, 962, y + 38, 98, 24, 'rgba(38,96,42,0.9)');
      txt(ctx, t('challenge_done_tag'), 1011, y + 51, { size: 13, color: PAPER, align: 'center' });
    }
  });
  toast(g);
}

export function drawStats(g) {
  const { ctx, save } = g;
  header(g, 'pilot_stats');
  const s = save.stats;
  const rows = [
    [t('stat_flights'), String(s.flights)],
    [t('stat_deliveries'), String(s.deliveries)],
    [t('stat_rings'), String(s.rings)],
    [t('stat_earned'), formatRp(s.earned)],
    [t('stat_best_grade'), s.bestGrade || '—'],
    [t('stat_stamps'), `${save.stamps.length} / ${ISLANDS.length}`],
  ];
  panel(ctx, 340, 150, 600, 400);
  rows.forEach(([k, v], i) => {
    const y = 196 + i * 58;
    txt(ctx, k, 380, y, { size: 19, color: 'rgba(43,28,16,0.7)' });
    txt(ctx, v, 900, y, { size: 22, color: INK, align: 'right' });
  });
  toast(g);
}

// ---------------------------------------------------------------------------
export function drawSettings(g) {
  const { ctx, save } = g;
  header(g, 'settings');
  const lx = 250;
  const rowY = [168, 244, 320, 396, 472, 548];
  // Season
  txt(ctx, t('season_wind'), lx, rowY[0] + 22, { size: 20, color: INK });
  ['calm', 'breezy', 'stormy'].forEach((sname, i) => {
    button(g, `season-${sname}`, 560 + i * 160, rowY[0], 148, 44, t('season_' + sname), { size: 16, fill: save.season === sname ? '#a34d0f' : '#5a4632' });
  });
  // Music level
  txt(ctx, t('music'), lx, rowY[1] + 22, { size: 20, color: INK });
  button(g, 'music--1', 560, rowY[1], 52, 44, '−', { size: 22 });
  for (let i = 0; i < 5; i++) {
    roundRect(ctx, 628 + i * 46, rowY[1] + 8, 38, 28, 6);
    ctx.fillStyle = i < save.musicLevel ? GOLD : 'rgba(43,28,16,0.2)';
    ctx.fill();
  }
  txt(ctx, `${save.musicLevel} / 5`, 876, rowY[1] + 22, { size: 19, color: INK });
  button(g, 'music-1', 956, rowY[1], 52, 44, '+', { size: 22 });
  // SFX level
  txt(ctx, t('sfx'), lx, rowY[2] + 22, { size: 20, color: INK });
  button(g, 'sfx--1', 560, rowY[2], 52, 44, '−', { size: 22 });
  for (let i = 0; i < 5; i++) {
    roundRect(ctx, 628 + i * 46, rowY[2] + 8, 38, 28, 6);
    ctx.fillStyle = i < save.sfxLevel ? GOLD : 'rgba(43,28,16,0.2)';
    ctx.fill();
  }
  txt(ctx, `${save.sfxLevel} / 5`, 876, rowY[2] + 22, { size: 19, color: INK });
  button(g, 'sfx-1', 956, rowY[2], 52, 44, '+', { size: 22 });
  // Sound on/off
  txt(ctx, t('sound'), lx, rowY[3] + 22, { size: 20, color: INK });
  button(g, 'sound-toggle', 560, rowY[3], 148, 44, save.sound ? t('on') : t('off'), { size: 16, fill: save.sound ? '#a34d0f' : '#5a4632' });
  // Language
  txt(ctx, t('language'), lx, rowY[4] + 22, { size: 20, color: INK });
  button(g, 'lang-en', 560, rowY[4], 200, 44, 'ENGLISH', { size: 16, fill: save.language === 'en' ? '#a34d0f' : '#5a4632' });
  button(g, 'lang-id', 776, rowY[4], 232, 44, 'BAHASA INDONESIA', { size: 16, fill: save.language === 'id' ? '#a34d0f' : '#5a4632' });
  // Reset
  button(g, 'reset-save', 560, rowY[5], 240, 44, t('reset_save'), { size: 16, fill: '#7a2a1a' });
  toast(g);
}

export function drawHowto(g) {
  const { ctx } = g;
  header(g, 'how_to_play');
  panel(ctx, 240, 150, 800, 330);
  ctx.font = 'normal 19px system-ui, sans-serif';
  wrap(ctx, t('howto_body'), 720).forEach((line, i) => {
    txt(ctx, line, 280, 196 + i * 32, { size: 19, color: INK, weight: 'normal' });
  });
  toast(g);
}

// ---------------------------------------------------------------------------
export function drawPause(g) {
  const { ctx } = g;
  ctx.fillStyle = 'rgba(16,20,28,0.62)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, 440, 190, 400, 330);
  txt(ctx, t('paused'), W / 2, 240, { size: 36, color: INK, align: 'center', font: 'Georgia, serif' });
  button(g, 'resume', 480, 286, 320, 52, t('resume'), { size: 20 });
  button(g, 'pause-controls', 480, 354, 320, 52, t('controls'), { size: 20 });
  button(g, 'quit', 480, 422, 320, 52, t('quit_to_title'), { size: 20, fill: '#7a2a1a' });
}

// ---------------------------------------------------------------------------
export function drawReceipt(g) {
  const { ctx, receipt: r, lastJob: job } = g;
  drawBackdrop(ctx, { flown: g.time * 24, time: g.time });
  panel(ctx, 250, 84, 780, 520);
  const titleKey = r.outcome === 'delivered' ? 'delivered_title' : r.outcome === 'water' ? 'water_arrival_title'
    : r.outcome === 'taxied' ? 'taxied_title' : r.outcome === 'missed' ? 'missed_title' : 'ditched_title';
  txt(ctx, t(titleKey), 290, 128, { size: 31, color: INK, font: 'Georgia, serif' });
  txt(ctx, t('from_to', { from: job.fromName, to: job.toName }), 290, 168, { size: 20, color: 'rgba(43,28,16,0.8)' });
  txt(ctx, t('flight_time', { time: formatTime(r.flightTime) }), 990, 128, { size: 17, color: 'rgba(43,28,16,0.7)', align: 'right' });

  if (r.grade) {
    txt(ctx, t('grade'), 290, 226, { size: 17, color: 'rgba(43,28,16,0.6)' });
    txt(ctx, r.grade, 356, 232, { size: 56, color: '#a34d0f', font: 'Georgia, serif' });
    const bars = [
      [t('softness'), r.bars.softness],
      [t('centreline'), r.bars.centreline],
      [t('approach_bar'), r.bars.approach],
    ];
    bars.forEach(([label, frac], i) => {
      const y = 200 + i * 34;
      txt(ctx, label, 430, y + 10, { size: 16, color: 'rgba(43,28,16,0.75)' });
      roundRect(ctx, 560, y, 250, 19, 9);
      ctx.fillStyle = 'rgba(43,28,16,0.15)';
      ctx.fill();
      roundRect(ctx, 560, y, Math.max(12, 250 * frac), 19, 9);
      ctx.fillStyle = GOLD;
      ctx.fill();
    });
    // The TERKIRIM postmark: clear of the grade bars and of every amount below.
    ctx.save();
    ctx.translate(922, 232);
    ctx.rotate(-0.16);
    roundRect(ctx, -78, -34, 156, 68, 10);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(211,63,46,0.9)';
    ctx.stroke();
    txt(ctx, 'TERKIRIM', 0, 2, { size: 27, color: 'rgba(211,63,46,0.9)', align: 'center' });
    ctx.restore();
  }

  if (r.outcome === 'taxied') wrappedBody(g, 'taxied_body', 290, 240, 700);
  if (r.outcome === 'missed') wrappedBody(g, 'missed_body', 290, 240, 700);
  if (r.outcome === 'ditched') wrappedBody(g, 'ditched_body', 290, 240, 700);

  ctx.strokeStyle = 'rgba(43,28,16,0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(290, 330);
  ctx.lineTo(990, 330);
  ctx.stroke();

  let y = 362;
  for (const line of r.lines) {
    const label = line.key === 'ticket' ? t('ticket_pay')
      : line.key === 'rings' ? t('rings_pay', { n: line.n })
        : line.key === 'centre' ? t('centre_pay', { n: line.n })
          : line.key === 'grade' ? t('grade_bonus', { grade: line.grade })
            : line.key === 'challenge' ? t('challenge_pay', { name: line.name[g.save.language] ?? line.name.en })
              : t('harbour_fee');
    txt(ctx, label, 290, y, { size: 18, color: 'rgba(43,28,16,0.85)', weight: 'normal' });
    txt(ctx, formatRp(line.amount), 990, y, { size: 19, color: INK, align: 'right' });
    y += 34;
  }
  txt(ctx, t('total'), 290, y + 8, { size: 22, color: INK });
  txt(ctx, formatRp(r.total), 990, y + 8, { size: 24, color: '#a34d0f', align: 'right' });
  y += 44;
  if (r.stampEarned) txt(ctx, t('stamp_earned', { island: r.stampEarned }), 290, y, { size: 17, color: '#2c6e2c' });
  txt(ctx, t('new_balance', { amount: formatRp(r.newSaldo) }), 990, y, { size: 17, color: 'rgba(43,28,16,0.75)', align: 'right' });

  button(g, 'rc-board', 270, 622, 240, 52, t('morning_board'), { size: 17 });
  button(g, 'rc-hangar', 520, 622, 240, 52, t('hangar'), { size: 17 });
  button(g, 'rc-title', 770, 622, 240, 52, t('title_button'), { size: 17 });
  toast(g);
}

function wrappedBody(g, key, x, y, w) {
  const { ctx } = g;
  ctx.font = 'normal 18px system-ui, sans-serif';
  wrap(ctx, t(key), w).forEach((line, i) => txt(ctx, line, x, y + i * 27, { size: 18, color: 'rgba(43,28,16,0.85)', weight: 'normal' }));
}

// ---------------------------------------------------------------------------
// The action handler: every button id routes here. Called on pointerdown, so the
// first click always registers.
export function act(g, id) {
  const { save, audio } = g;
  const click = () => audio.sfx('click');
  if (id === 'back') {
    click();
    if (g.returnTo === 'pause') {
      g.screen = 'flight';
      g.returnTo = 'title';
    } else g.screen = 'title';
    return;
  }
  if (id === 'new-game') {
    click();
    const keep = { language: save.language, season: save.season, sound: save.sound, musicLevel: save.musicLevel, sfxLevel: save.sfxLevel, scheme: save.scheme };
    g.save = { ...freshSave(), ...keep };
    g.boardKey = null;
    storeSave(g.save);
    g.screen = 'board';
    return;
  }
  if (id === 'continue' || id === 'go-board' || id === 'rc-board') { click(); g.screen = 'board'; return; }
  if (id === 'go-hangar' || id === 'rc-hangar') { click(); g.screen = 'hangar'; return; }
  if (id === 'go-controls') { click(); g.returnTo = 'title'; g.screen = 'controls'; return; }
  if (id === 'go-challenges') { click(); g.screen = 'challenges'; return; }
  if (id === 'go-stats') { click(); g.screen = 'stats'; return; }
  if (id === 'go-settings') { click(); g.screen = 'settings'; return; }
  if (id === 'go-howto') { click(); g.screen = 'howto'; return; }
  if (id === 'rc-title') { click(); g.screen = 'title'; return; }
  if (id.startsWith('fly-')) {
    const job = g.board[Number(id.slice(4))];
    if (job) g.startFlight(job);
    return;
  }
  if (id.startsWith('buy-')) {
    const part = id.slice(4);
    const level = save.upgrades[part];
    const price = UPGRADE_PRICES[part][level + 1];
    if (price !== undefined && save.saldo >= price) {
      save.saldo -= price;
      save.upgrades[part] = level + 1;
      storeSave(save);
      audio.sfx('success');
    }
    return;
  }
  if (id.startsWith('scheme-')) {
    const scheme = id.slice(7);
    g.input.setScheme(scheme);
    save.scheme = scheme;
    storeSave(save);
    click();
    if (scheme === 'gyro' && g.input.gyro.status === 'idle') g.input.enableGyro();
    return;
  }
  if (id === 'gyro-enable') {
    g.input.enableGyro(); // the permission request fires first, synchronously
    return;
  }
  if (id === 'gyro-calibrate') {
    g.input.calibrateGyro();
    g.toast = { text: t('calibrated'), until: g.time + 1.6 };
    return;
  }
  if (id.startsWith('sens-')) {
    g.input.setSensitivity(id.slice(5));
    click();
    return;
  }
  if (id.startsWith('season-')) {
    save.season = id.slice(7);
    g.boardKey = null;
    storeSave(save);
    click();
    return;
  }
  if (id === 'music--1' || id === 'music-1') {
    save.musicLevel = Math.min(5, Math.max(0, save.musicLevel + (id === 'music-1' ? 1 : -1)));
    audio.configure(save);
    storeSave(save);
    click();
    return;
  }
  if (id === 'sfx--1' || id === 'sfx-1') {
    save.sfxLevel = Math.min(5, Math.max(0, save.sfxLevel + (id === 'sfx-1' ? 1 : -1)));
    audio.configure(save);
    storeSave(save);
    click();
    return;
  }
  if (id === 'sound-toggle') {
    save.sound = !save.sound;
    audio.configure(save);
    storeSave(save);
    click();
    return;
  }
  if (id === 'lang-en' || id === 'lang-id') {
    save.language = id === 'lang-id' ? 'id' : 'en';
    setLanguage(save.language);
    g.boardKey = null;
    storeSave(save);
    click();
    return;
  }
  if (id === 'reset-save') {
    clearSave();
    const lang = save.language;
    g.save = freshSave();
    g.save.language = lang;
    setLanguage(lang);
    g.boardKey = null;
    storeSave(g.save);
    g.screen = 'title';
    g.toast = { text: t('reset_done'), until: g.time + 1.8 };
    return;
  }
  if (id === 'pause') {
    g.paused = true;
    audio.setEngine(0, false);
    return;
  }
  if (id === 'resume') {
    g.paused = false;
    click();
    return;
  }
  if (id === 'pause-controls') {
    g.returnTo = 'pause';
    g.screen = 'controls';
    click();
    return;
  }
  if (id === 'quit') {
    // Quitting abandons the flight: nothing is settled, nothing earned is touched.
    g.flight = null;
    g.paused = false;
    g.screen = 'title';
    audio.stopEngine();
    audio.stopMusic();
    audio.startMusic('menu');
    return;
  }
}
