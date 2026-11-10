"""Draw sim/results.png from the experiment outputs in sim/out (run sim/experiments.sh first)."""
import json, os, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "out")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "results.png")
load = lambda n: json.load(open(os.path.join(D, n + ".json")))
BLUE, ORANGE, GRAY, INK, MUTED, SURF = "#2a78d6", "#eb6834", "#8d8b85", "#0b0b0b", "#52514e", "#fcfcfb"
plt.rcParams.update({"font.size": 10, "axes.edgecolor": "#d8d6d0", "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED,
                     "axes.titlesize": 11, "axes.titleweight": "bold", "axes.titlecolor": INK, "figure.facecolor": SURF, "axes.facecolor": SURF})

def roll(xs, k):
    out = []
    for i in range(len(xs)):
        w = xs[max(0, i - k + 1): i + 1]
        out.append(sum(w) / len(w))
    return out

def style(ax, ylabel=None):
    ax.grid(axis="y", color="#ecebe7", linewidth=0.8)
    ax.spines[["top", "right"]].set_visible(False)
    ax.set_xlabel("day")
    if ylabel: ax.set_ylabel(ylabel)

sh, base = load("real"), load("shifted")
flat = load("real_flat")
days = [d["day"] for d in sh["daily"]]
fig, axs = plt.subplots(2, 3, figsize=(15, 8.4))
fig.suptitle("10x Blocker 1.1 learning loop: 1,000 simulated people, 30 days, the real extension and server code", fontsize=13, fontweight="bold", color=INK, x=0.01, ha="left")

# 1 detection
ax = axs[0][0]
g = [d["accGlobal"] * 100 for d in sh["daily"]]; p = [d["accPersonal"] * 100 for d in sh["daily"]]
ax.plot(days, g, color=BLUE, linewidth=2); ax.plot(days, p, color=ORANGE, linewidth=2)
ax.axhline(sh["detection"]["oracleGlobal"] * 100, color=GRAY, linestyle="--", linewidth=1)
ax.text(days[-1], g[-1] - 2.2, "shared model", color=BLUE, ha="right", fontsize=9)
ax.text(days[-1], p[-1] + 0.9, "shared + your personal layer", color=ORANGE, ha="right", fontsize=9)
ax.text(0.5, sh["detection"]["oracleGlobal"] * 100 - 1.6, "best any single refitted shared model could do", color=MUTED, fontsize=8)
ax.set_title("Telling drift from purpose (balanced accuracy)", loc="left"); ax.set_ylim(min(g) - 6, max(p) + 6); style(ax, "%")

# 2 newcomers
ax = axs[0][1]
labels = ["page shapes as recorded", "starting model wrong"]
first = [sh["detection"]["originalDay1"] * 100, base["detection"]["originalDay1"] * 100]
new = [sh["detection"]["newcomerDay1"] * 100, base["detection"]["newcomerDay1"] * 100]
x = [0, 1]; w = 0.36
b1 = ax.bar([i - w / 2 - 0.01 for i in x], first, w, color=BLUE)
b2 = ax.bar([i + w / 2 + 0.01 for i in x], new, w, color=ORANGE)
for bars in (b1, b2):
    for r in bars: ax.text(r.get_x() + r.get_width() / 2, r.get_height() + 0.6, f"{r.get_height():.1f}%", ha="center", fontsize=9, color=INK)
ax.set_xticks(x); ax.set_xticklabels(labels); ax.set_ylim(min(first + new) - 10, max(first + new) + 6)
ax.legend([b1, b2], ["first users, first day", "someone installing on day 20, first day"], frameon=False, fontsize=8.5, loc="upper left")
ax.set_title("No calibration: newcomers start from what everyone taught it", loc="left")
ax.grid(axis="y", color="#ecebe7", linewidth=0.8); ax.spines[["top", "right"]].set_visible(False); ax.set_ylabel("%")

# 3 wrong nudges
ax = axs[0][2]
ax.plot(days, roll([d["falseNudges"] / 1000 for d in sh["daily"]], 3), color=BLUE, linewidth=2)
ax.set_title("Wrong nudges per person per day", loc="left"); ax.set_ylim(0, None); style(ax)

# 4 missed minutes
ax = axs[1][0]
ax.plot(days, roll([d["missedMin"] / 1000 for d in sh["daily"]], 3), color=BLUE, linewidth=2)
ax.set_title("Drift minutes it did not catch, per person per day", loc="left"); ax.set_ylim(0, None); style(ax)

# 5 bandit
ax = axs[1][1]
t = roll([d["successThompson"] * 100 for d in sh["daily"]], 7); r = roll([d["successRandom"] * 100 for d in sh["daily"]], 7)
fl = roll([d["successThompson"] * 100 for d in flat["daily"]], 7)
ax.plot(days, t, color=ORANGE, linewidth=2); ax.plot(days, fl, color=GRAY, linewidth=1.6, linestyle="--"); ax.plot(days, r, color=BLUE, linewidth=2)
lo = min(min(r), min(fl), min(t)) - 4; ax.set_ylim(lo, max(t) + 6)
ax.text(days[-1], t[-1] + 1.0, "per-context choice + response map", color=ORANGE, ha="right", fontsize=9)
ax.text(days[-1], fl[-1] + 1.0, "one belief for every context (1.0)", color=MUTED, ha="right", fontsize=8.5)
ax.text(days[-1], r[-1] - 2.4, "random nudge (control group)", color=BLUE, ha="right", fontsize=9)
ax.set_title("Nudges that worked (7-day average)", loc="left"); style(ax, "%")

# 6 stress
ax = axs[1][2]
runs = [("real", "default privacy noise"), ("real_sigma0", "no privacy noise"), ("real_sigma4", "double privacy noise"),
        ("small_200", "only 200 people"), ("attack_naive", "10% attackers, huge updates"), ("attack_smart05", "5% careful attackers"),
        ("attack_smart", "10% careful attackers"), ("attack_smart_mean", "5% careful, plain average")]
vals = [load(k)["detection"]["globalEnd"] * 100 for k, _ in runs]
ys = list(range(len(runs)))[::-1]
bars = ax.barh(ys, vals, 0.62, color=[BLUE if "attack" not in k else ORANGE for k, _ in runs])
for yv, v in zip(ys, vals): ax.text(v + 0.3, yv, f"{v:.1f}%", va="center", fontsize=8.5, color=INK)
ax.axvline(sh["detection"]["globalDay0"] * 100, color=GRAY, linestyle="--", linewidth=1)
ax.text(sh["detection"]["globalDay0"] * 100 + 0.2, len(runs) - 0.45, "day 0", color=MUTED, fontsize=8)
ax.set_yticks(ys); ax.set_yticklabels([l for _, l in runs], fontsize=8.5); ax.set_xlim(min(vals + [sh["detection"]["globalDay0"] * 100]) - 6, max(vals) + 4)
ax.set_title("Shared model after 30 days, under stress", loc="left"); ax.set_xlabel("balanced accuracy %")
ax.spines[["top", "right"]].set_visible(False); ax.grid(axis="x", color="#ecebe7", linewidth=0.8)

fig.text(0.01, 0.004, "Simulated world in sim/simulate.js: 4 kinds of people, 8 kinds of pages with the page shapes recorded by the v0.4 tester; 'starting model wrong' = page shapes differ from what the built-in model assumes.\n"
         "How people respond to each nudge in each context is an assumption. Simulation, not real users.", fontsize=8, color=MUTED)
fig.tight_layout(rect=[0, 0.035, 1, 0.95])
fig.savefig(OUT, dpi=140)
print("wrote", OUT)
