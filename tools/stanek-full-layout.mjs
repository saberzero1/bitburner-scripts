// Stanek layout search for big grids (BN12 caps the grid at 25x25 from BN12.183; 25x24 at BN12.181-182): place the chosen
// non-booster fragments and as many boosters as fit, maximising sum(weight x distinct boosters touching each fragment).
// Each fragment's effect is ~c x 1.1^boosters with c >> 1 in BN12 (Stanek power x1.02^level), so a booster is worth the
// same x1.1 to whichever fragment it touches, and one booster touching two fragments counts twice.
// usage: node tools/stanek-full-layout.mjs fragdefs.json W H "0,1,18,25,..." [seconds=60] [seed=1] [weights "id:w,..."]
// fragdefs.json = ns.stanek.fragmentDefinitions(). Rotation semantics mirror the game's Fragment.fullAt.
import fs from "fs";

const [defsPath, Ws, Hs, idsArg, secsArg = "60", seedArg = "1", wArg = ""] = process.argv.slice(2);
const W = +Ws, H = +Hs, IDS = idsArg.split(",").map(Number), SECS = +secsArg;
const defs = Object.fromEntries(JSON.parse(fs.readFileSync(defsPath, "utf8")).map((d) => [d.id, d]));
const weight = Object.fromEntries(IDS.map((i) => [i, 1]));
for (const kv of wArg.split(",").filter(Boolean)) { const [k, v] = kv.split(":"); weight[+k] = +v; }
let seed = +seedArg;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

function full(shape, x, y, r) {
    const w = r % 2 ? shape.length : shape[0].length, h = r % 2 ? shape[0].length : shape.length;
    let sx = 0, sy = 0, mx = 1, my = 1;
    if (r === 1) { sx = w - 1; mx = -1; } else if (r === 2) { sx = w - 1; sy = h - 1; mx = -1; my = -1; } else if (r === 3) { sy = h - 1; my = -1; }
    let qx = sx + mx * x, qy = sy + my * y;
    if (r % 2) [qx, qy] = [qy, qx];
    return !!shape[qy][qx];
}
function placements(id) {
    const s = defs[id].shape, out = [], seen = new Set();
    for (let r = 0; r < 4; r++) {
        const w = r % 2 ? s.length : s[0].length, h = r % 2 ? s[0].length : s.length;
        for (let x = 0; x + w <= W; x++) for (let y = 0; y + h <= H; y++) {
            const cells = [];
            for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) if (full(s, cx, cy, r)) cells.push((y + cy) * W + x + cx);
            const key = cells.slice().sort((a, b) => a - b).join(",");
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ id, x, y, r, cells });
        }
    }
    return out;
}
const nb = (c) => { const x = c % W, y = (c - x) / W, o = []; if (x > 0) o.push(c - 1); if (x < W - 1) o.push(c + 1); if (y > 0) o.push(c - W); if (y < H - 1) o.push(c + W); return o; };
const FP = Object.fromEntries(IDS.map((i) => [i, placements(i)]));
const BP = [100, 101, 102, 103, 104, 105, 106, 107].flatMap(placements);
for (const p of BP) p.nbr = [...new Set(p.cells.flatMap(nb))];

// State: grid of owner indices (-1 empty; 0..F-1 fragments; F+ boosters)
function evaluate(frags, boosters) {
    const owner = new Int32Array(W * H).fill(-1);
    frags.forEach((f, i) => f.cells.forEach((c) => (owner[c] = i)));
    const touch = frags.map(() => new Set());
    boosters.forEach((b, j) => { for (const c of b.nbr) if (owner[c] >= 0 && owner[c] < frags.length) touch[owner[c]].add(j); });
    return touch.map((s) => s.size);
}
function fill(frags, boosters) {
    // Greedy: add boosters by gain (sum of weights of fragments touched), random tie-break, until nothing positive fits
    const F = frags.length, owner = new Int32Array(W * H).fill(-1);
    frags.forEach((f, i) => f.cells.forEach((c) => (owner[c] = i)));
    boosters.forEach((b, j) => b.cells.forEach((c) => (owner[c] = F + j)));
    for (;;) {
        let best = [], bestGain = 0;
        for (const p of BP) {
            if (p.cells.some((c) => owner[c] !== -1)) continue;
            let g = 0; const seen = new Set();
            for (const c of p.nbr) { const o = owner[c]; if (o >= 0 && o < F && !seen.has(o)) { seen.add(o); g += weight[frags[o].id]; } }
            if (g > bestGain) { bestGain = g; best = [p]; } else if (g === bestGain && g > 0) best.push(p);
        }
        if (!bestGain) break;
        const p = pick(best);
        p.cells.forEach((c) => (owner[c] = F + boosters.length));
        boosters.push(p);
    }
    return boosters;
}
const score = (frags, counts) => counts.reduce((t, n, i) => t + weight[frags[i].id] * n, 0);
function randomFrags() {
    for (let tries = 0; tries < 1000; tries++) {
        const used = new Set(), out = [];
        let ok = true;
        for (const id of IDS) {
            let placed = false;
            for (let k = 0; k < 400 && !placed; k++) {
                const p = pick(FP[id]);
                // keep a 1-cell gap between fragments so boosters can surround them
                if (p.cells.some((c) => used.has(c) || nb(c).some((n) => used.has(n)))) continue;
                p.cells.forEach((c) => used.add(c)); out.push(p); placed = true;
            }
            if (!placed) { ok = false; break; }
        }
        if (ok) return out;
    }
    throw new Error("could not place fragments");
}

const deadline = Date.now() + SECS * 1000;
let best = null;
let cur = null;
let iter = 0;
while (Date.now() < deadline) {
    iter++;
    let frags, boosters;
    if (!cur || rnd() < 0.05) { frags = randomFrags(); boosters = fill(frags, []); }
    else {
        frags = cur.frags.slice();
        boosters = cur.boosters.slice();
        if (rnd() < 0.5) {
            // ruin & recreate: drop boosters inside a random window and refill
            const cx = Math.floor(rnd() * W), cy = Math.floor(rnd() * H), rad = 2 + Math.floor(rnd() * 4);
            boosters = boosters.filter((b) => !b.cells.some((c) => Math.abs((c % W) - cx) <= rad && Math.abs(Math.floor(c / W) - cy) <= rad));
        } else {
            // move one fragment: drop it and boosters around its old and new spot
            const i = Math.floor(rnd() * frags.length);
            const occupied = new Set(frags.flatMap((f, j) => (j === i ? [] : f.cells)));
            const cands = FP[frags[i].id].filter((p) => !p.cells.some((c) => occupied.has(c) || nb(c).some((n) => occupied.has(n))));
            if (!cands.length) continue;
            const np = pick(cands), area = new Set([...frags[i].cells, ...np.cells].flatMap((c) => [c, ...nb(c), ...nb(c).flatMap(nb)]));
            frags[i] = np;
            boosters = boosters.filter((b) => !b.cells.some((c) => area.has(c) || np.cells.includes(c)));
        }
        boosters = fill(frags, boosters);
    }
    const counts = evaluate(frags, boosters), s = score(frags, counts);
    if (!cur || s >= cur.s || rnd() < 0.002) cur = { frags, boosters, counts, s };
    if (!best || s > best.s) { best = { frags, boosters, counts, s }; }
}
const grid = Array.from({ length: H }, () => Array(W).fill("."));
best.frags.forEach((f, i) => f.cells.forEach((c) => (grid[Math.floor(c / W)][c % W] = "ABCDEFGHIJKLMNOP"[i])));
best.boosters.forEach((b, j) => b.cells.forEach((c) => (grid[Math.floor(c / W)][c % W] = "abcdefghijklmnopqrstuvwxyz"[j % 26])));
console.log(JSON.stringify({
    W, H, iter, score: best.s, boosters: best.boosters.length,
    perFragment: Object.fromEntries(best.frags.map((f, i) => [f.id, best.counts[i]])),
    grid: grid.map((r) => r.join("")),
    fragments: [...best.frags, ...best.boosters].map((p) => ({ id: p.id, x: p.x, y: p.y, rotation: p.r })),
}));
