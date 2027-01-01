// [offset, duration] in 24 kHz samples of effects.wav
export const cues = {
  "sword": [
    0,
    17280
  ],
  "bow": [
    19680,
    13732
  ],
  "bolt": [
    35812,
    12632
  ],
  "hit": [
    50844,
    8640
  ],
  "enemy": [
    61884,
    18560
  ],
  "heavy": [
    82844,
    90148
  ],
  "core": [
    175392,
    29672
  ],
  "shatter": [
    207464,
    42705
  ],
  "death": [
    252569,
    32940
  ],
  "fallen": [
    287909,
    63452
  ],
  "respawn": [
    353761,
    61524
  ],
  "step": [
    417685,
    4132
  ],
  "nova": [
    424217,
    54632
  ],
  "heal": [
    481249,
    34226
  ],
  "freeze": [
    517875,
    58260
  ],
  "volley": [
    578535,
    18606
  ],
  "blast": [
    599541,
    18133
  ],
  "coins": [
    620074,
    22560
  ],
  "buy": [
    645034,
    21524
  ],
  "repair": [
    668958,
    44564
  ],
  "level": [
    715922,
    39360
  ],
  "wave": [
    757682,
    80640
  ],
  "clear": [
    840722,
    37440
  ],
  "boss": [
    880562,
    113785
  ],
  "warn": [
    996747,
    23040
  ],
  "quake": [
    1022187,
    47267
  ],
  "victory": [
    1071854,
    64511
  ],
  "defeat": [
    1138765,
    124080
  ],
  "click": [
    1265245,
    4319
  ],
  "ready": [
    1271964,
    12000
  ],
  "danger": [
    1286364,
    36952
  ],
  "portal": [
    1325716,
    80400
  ]
}
// Aliases share existing samples. Enumerating the bank still lists each WAV slice once.
Object.defineProperties(cues,{
  guardShot:{value:cues.bow},
  cannonShot:{value:cues.heavy},
  guardImpact:{value:cues.hit},
  cannonImpact:{value:cues.blast},
  towerDown:{value:cues.shatter}
})
