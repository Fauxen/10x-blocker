#!/bin/sh
# Robustness experiments for the learning loop. Each line is one 30-day simulated population.
# "real" = page shapes as recorded by the v0.4 tester; "shifted" = the starting model is clearly wrong in places.
cd "$(dirname "$0")/.." && OUT=${1:-sim/out} && mkdir -p "$OUT"
run() { name=$1; shift; node sim/simulate.js --quiet --out "$OUT/$name.json" "$@"; }
run real              --world real
run shifted           --world shifted
run real_flat         --world real --flat
run real_sigma0       --world real --sigma 0
run real_sigma4       --world real --sigma 4
run attack_naive      --world real --attack 0.1
run attack_smart      --world real --attack 0.1 --attackstyle smart
run attack_smart05    --world real --attack 0.05 --attackstyle smart
run attack_smart_mean --world real --attack 0.05 --attackstyle smart --trim 0
run small_200         --world real --users 200 --newusers 20
run seed2             --world real --seed 2
run seed3             --world real --seed 3
