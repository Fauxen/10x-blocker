"""Checks the shipped page-shape model against v0.4 tester recordings, the way the README reports it.

    python3 tools/check_detector.py <windows.json> <feedback.json>      (needs numpy and scikit-learn)

Each window gets the features the extension scores: that site's windows over the previous 60 seconds. Windows are
labelled by the person's answers in the minute before each answer (and by the v0.2 calibration labels, if any). It
prints the AUC of the shipped detector, then of models refitted on the same data, both in-sample and leave-one-site-out.
"""
import json, math, sys, bisect, collections
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

SEED = {"mu": [2.864611873753664, 0.2972183654745831, 0.19032986140448835, 0.715864196283002],
        "sd": [2.4505643263480885, 0.35845919974210294, 0.16898354230367907, 0.7026467296582359],
        "coef": [1.4800428271561383, 1.8533046514262468, -0.298113031467954, 0.6129948627050336], "intercept": 0.9577923517560816}
W = sorted((w for w in json.load(open(sys.argv[1])) if not w.get("synthetic")), key=lambda w: w["t"])
F = json.load(open(sys.argv[2]))
inputs = lambda f: [min(f["iv"], 10), f["ms"], f["ts"], math.log1p(10 * f["is"])]
logit = lambda f: SEED["intercept"] + sum(SEED["coef"][i] * (x - SEED["mu"][i]) / SEED["sd"][i] for i, x in enumerate(inputs(f)))

byhost = collections.defaultdict(list)
for i, w in enumerate(W): byhost[w["host"]].append(i)
feat = [None] * len(W)
for h, idx in byhost.items():
    tt = [W[i]["t"] for i in idx]
    for k, i in enumerate(idx):
        win = [W[j] for j in idx[bisect.bisect_right(tt, W[i]["t"] - 60000):k + 1]]
        sh = [w for w in win if (w.get("shapeSamples") or 0) > 0]
        m = lambda key: sum(w.get(key) or 0 for w in sh) / len(sh) if sh else 0
        f = {"iv": m("itemsInView"), "ms": m("mediaShare"), "ts": m("textShare"), "is": sum((w.get("itemsSeen") or 0) / (w.get("dur") or 5) for w in win) / len(win)}
        for key in ["scrollEvents", "keys", "clicks", "videoSecs", "activeSecs"]: f[key] = sum(w.get(key) or 0 for w in win) / (5 * len(win))
        feat[i] = f

CAL = {"feed": 1, "reading": 0, "research": 0, "video": 0}
def labels(implicit):
    out = {i: (CAL[w["label"]], "calibration") for i, w in enumerate(W) if w.get("label") in CAL}
    for e in F:
        y = {"drifting": 1, "focused": 0}.get(e.get("action")) if e["kind"] == "user" else \
            ({"close": 1, "ack": 1, "keep": 1, "wrong": 0}.get(e.get("action")) if e["kind"] == "nudge-action" and (implicit or e.get("action") == "wrong") else None)
        idx = byhost.get(e["host"])
        if y is None or not idx: continue
        tt = [W[i]["t"] for i in idx]
        for i in idx[bisect.bisect_left(tt, e["t"] - 60000):bisect.bisect_right(tt, e["t"] + 1000)]:
            if i not in out or out[i][1] == "calibration": out[i] = (y, e["kind"])
    return out

for name, implicit in [("explicit answers + calibration", False), ("all answers incl. Got it / Close / Keep going", True)]:
    L = labels(implicit); idx = sorted(L); y = np.array([L[i][0] for i in idx]); hosts = np.array([W[i]["host"] for i in idx])
    base = np.array([logit(feat[i]) for i in idx])
    ans = [k for k, i in enumerate(idx) if L[i][1] != "calibration"]
    print(f"{name}: {len(idx)} windows ({int(y.sum())} drifting). Shipped detector AUC {roc_auc_score(y, base):.3f}; "
          f"on windows labelled by later answers only ({len(ans)}): {roc_auc_score(y[ans], base[ans]):.3f}")
    for label, fx in [("refit, same 4 inputs", lambda f: inputs(f)), ("refit + scroll/key/click/video counts", lambda f: inputs(f) + [math.log1p(f[k]) for k in ["scrollEvents", "keys", "clicks", "videoSecs", "activeSecs"]])]:
        X = np.array([fx(feat[i]) for i in idx]); X = (X - X.mean(0)) / (X.std(0) + 1e-9)
        ins = roc_auc_score(y, LogisticRegression(C=0.3, max_iter=2000).fit(X, y).decision_function(X))
        pred = np.zeros(len(y))
        for h in set(hosts):
            te = hosts == h
            if len(set(y[~te])) < 2: continue
            pred[te] = LogisticRegression(C=0.3, max_iter=2000).fit(X[~te], y[~te]).decision_function(X[te])
        print(f"   {label}: in-sample AUC {ins:.3f}, leave-one-site-out AUC {roc_auc_score(y, pred):.3f}"
              f" (on the later-answer windows only, comparable with the shipped detector's number above: {roc_auc_score(y[ans], pred[ans]):.3f})")
