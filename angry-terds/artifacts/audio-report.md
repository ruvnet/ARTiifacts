# Audio check

OfflineAudioContext render in headless Chrome, 44100 Hz stereo. 66/66 pass, 0 page errors.
Limits: no NaN, peak <= 1.0, RMS >= 0.01 (music 0.005), one-shot duration <= 2.8 s.
RMS is taken over the audible span (up to the last sample above 0.001).

| sound | duration s | peak | RMS | result |
|---|---|---|---|---|
| ui_tap | 0.06 | 0.235 | 0.045 | ok |
| ui_back | 0.09 | 0.220 | 0.051 | ok |
| stretch | 0.14 | 0.189 | 0.043 | ok |
| launch | 0.54 | 0.773 | 0.168 | ok |
| fart | 0.54 | 0.774 | 0.168 | ok |
| whoosh | 0.34 | 0.376 | 0.056 | ok |
| ability_boost | 0.54 | 0.807 | 0.169 | ok |
| ability_split | 0.24 | 0.426 | 0.056 | ok |
| ability_spray | 0.54 | 0.555 | 0.112 | ok |
| ability_acid | 0.42 | 0.372 | 0.077 | ok |
| ability_slam | 0.65 | 0.402 | 0.181 | ok |
| ability_bomb | 1.10 | 0.762 | 0.094 | ok |
| splat | 0.17 | 0.458 | 0.096 | ok |
| hit_wood | 0.11 | 0.443 | 0.070 | ok |
| hit_glass | 0.18 | 0.341 | 0.063 | ok |
| hit_stone | 0.18 | 0.436 | 0.085 | ok |
| break_wood | 0.34 | 0.658 | 0.052 | ok |
| break_glass | 0.50 | 0.442 | 0.083 | ok |
| break_stone | 0.47 | 0.554 | 0.071 | ok |
| enemy_hit | 0.13 | 0.238 | 0.045 | ok |
| enemy_die_soap | 0.44 | 0.447 | 0.084 | ok |
| enemy_die_tp | 0.48 | 0.391 | 0.086 | ok |
| enemy_die_spray | 0.64 | 0.725 | 0.168 | ok |
| enemy_die_toilet | 1.26 | 0.480 | 0.086 | ok |
| explosion | 0.76 | 0.600 | 0.106 | ok |
| acid | 1.07 | 0.587 | 0.140 | ok |
| star | 0.45 | 0.439 | 0.077 | ok |
| win | 2.09 | 0.625 | 0.166 | ok |
| lose | 1.93 | 0.580 | 0.190 | ok |
| score_tick | 0.04 | 0.166 | 0.031 | ok |
| animal_0 | 0.41 | 0.649 | 0.196 | ok |
| animal_1 | 0.51 | 0.601 | 0.140 | ok |
| animal_2 | 0.51 | 0.586 | 0.119 | ok |
| animal_3 | 0.48 | 0.632 | 0.207 | ok |
| animal_4 | 0.55 | 0.697 | 0.163 | ok |
| animal_5 | 0.66 | 0.584 | 0.142 | ok |
| geyser_on | 0.56 | 0.453 | 0.086 | ok |
| jet_lift | 0.24 | 0.176 | 0.028 | ok |
| gust | 0.85 | 0.107 | 0.013 | ok |
| drain_in | 0.27 | 0.174 | 0.047 | ok |
| drain_out | 0.20 | 0.316 | 0.062 | ok |
| bonk | 0.22 | 0.149 | 0.037 | ok |
| sproing | 0.28 | 0.379 | 0.064 | ok |
| bubble_pop | 0.34 | 0.345 | 0.066 | ok |
| blade_hit | 0.21 | 0.203 | 0.031 | ok |
| thunder | 1.12 | 0.447 | 0.051 | ok |
| king_swat | 0.33 | 0.567 | 0.077 | ok |
| king_blow | 1.13 | 0.347 | 0.036 | ok |
| king_throw | 0.30 | 0.140 | 0.032 | ok |
| plunger_hit | 0.14 | 0.188 | 0.036 | ok |
| king_summon | 0.71 | 0.610 | 0.169 | ok |
| shield_up | 0.44 | 0.241 | 0.057 | ok |
| shield_down | 0.39 | 0.247 | 0.057 | ok |
| shield_hit | 0.16 | 0.126 | 0.028 | ok |
| place | 0.10 | 0.133 | 0.021 | ok |
| erase | 0.17 | 0.191 | 0.029 | ok |
| nope | 0.20 | 0.406 | 0.176 | ok |
| rewind | 0.32 | 0.126 | 0.021 | ok |
| rank | 0.50 | 0.374 | 0.064 | ok |
| coach | 0.33 | 0.340 | 0.187 | ok |
| king_laugh | 0.79 | 0.574 | 0.108 | ok |
| king_ouch | 0.31 | 0.512 | 0.123 | ok |
| all sounds at once | 1.96 | 0.908 | 0.247 | ok |
| music menu (8 bars) | 18.96 | 0.317 | 0.017 | ok |
| music game (8 bars) | 18.96 | 0.408 | 0.027 | ok |
| music world4 (8 bars) | 18.96 | 0.471 | 0.030 | ok |
