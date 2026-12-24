/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/rides.json`.
 */
export type Rides = {
  "address": "kCG8Utmwj5MosjYfAB4BdDM8LkgxTz2PAWtmm1c5bQq",
  "metadata": {
    "name": "rides",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "BlockAssist rides program"
  },
  "instructions": [
    {
      "name": "acceptAdmin",
      "discriminator": [
        112,
        42,
        45,
        90,
        116,
        181,
        13,
        170
      ],
      "accounts": [
        {
          "name": "newAdmin",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "acceptOffer",
      "discriminator": [
        227,
        82,
        234,
        131,
        1,
        18,
        48,
        2
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "refund",
          "type": "u64"
        }
      ]
    },
    {
      "name": "acceptRide",
      "discriminator": [
        208,
        246,
        118,
        77,
        20,
        106,
        157,
        232
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "fare",
          "type": "u64"
        },
        {
          "name": "termsHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "askPanel",
      "discriminator": [
        208,
        79,
        224,
        149,
        156,
        25,
        98,
        122
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "bookRide",
      "discriminator": [
        208,
        49,
        245,
        94,
        6,
        102,
        24,
        144
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "rider",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "rider"
              },
              {
                "kind": "arg",
                "path": "rideId"
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "riderUsdc",
          "writable": true
        },
        {
          "name": "vaultUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "rideId",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "driver",
          "type": "pubkey"
        },
        {
          "name": "fare",
          "type": "u64"
        },
        {
          "name": "termsHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "cancelRide",
      "discriminator": [
        150,
        77,
        203,
        32,
        143,
        141,
        243,
        192
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "closeRide",
      "discriminator": [
        200,
        238,
        85,
        191,
        109,
        87,
        100,
        89
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "payer",
          "writable": true
        },
        {
          "name": "vaultUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "ride.usdc_mint",
                "account": "ride"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "payerUsdc",
          "writable": true,
          "optional": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "concede",
      "discriminator": [
        19,
        182,
        3,
        3,
        43,
        35,
        60,
        202
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "confirm",
      "discriminator": [
        174,
        1,
        15,
        213,
        3,
        190,
        131,
        0
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "endTrip",
      "discriminator": [
        111,
        163,
        201,
        234,
        81,
        242,
        95,
        197
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "expireDispute",
      "discriminator": [
        241,
        116,
        178,
        182,
        234,
        173,
        61,
        120
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "expireRide",
      "discriminator": [
        253,
        195,
        9,
        122,
        146,
        213,
        80,
        185
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "finalize",
      "discriminator": [
        171,
        61,
        218,
        56,
        127,
        115,
        12,
        217
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "initializeConfig",
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "program",
          "address": "kCG8Utmwj5MosjYfAB4BdDM8LkgxTz2PAWtmm1c5bQq"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "admin",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "makeOffer",
      "discriminator": [
        214,
        98,
        97,
        35,
        59,
        12,
        44,
        178
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "refund",
          "type": "u64"
        }
      ]
    },
    {
      "name": "markArrived",
      "discriminator": [
        197,
        199,
        168,
        166,
        206,
        72,
        124,
        191
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    },
    {
      "name": "openDispute",
      "discriminator": [
        137,
        25,
        99,
        119,
        23,
        223,
        161,
        42
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "asked",
          "type": "u64"
        }
      ]
    },
    {
      "name": "payOut",
      "discriminator": [
        122,
        7,
        14,
        119,
        71,
        188,
        166,
        34
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "vaultUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "ride.usdc_mint",
                "account": "ride"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "to",
          "type": {
            "defined": {
              "name": "party"
            }
          }
        }
      ]
    },
    {
      "name": "proposeAdmin",
      "discriminator": [
        121,
        214,
        199,
        212,
        87,
        39,
        117,
        234
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "newAdmin",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "resolveDispute",
      "discriminator": [
        231,
        6,
        202,
        6,
        96,
        103,
        12,
        230
      ],
      "accounts": [
        {
          "name": "resolver",
          "signer": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  111,
                  108,
                  118,
                  101,
                  114
                ]
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                11,
                16,
                152,
                231,
                68,
                17,
                253,
                65,
                166,
                120,
                230,
                243,
                109,
                186,
                98,
                35,
                95,
                124,
                113,
                51,
                224,
                196,
                159,
                136,
                127,
                36,
                152,
                255,
                70,
                150,
                104,
                162
              ]
            }
          }
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "riderBps",
          "type": "u16"
        },
        {
          "name": "disputedAt",
          "type": "i64"
        }
      ]
    },
    {
      "name": "setPaused",
      "discriminator": [
        91,
        60,
        125,
        192,
        176,
        225,
        166,
        218
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "startTrip",
      "discriminator": [
        20,
        183,
        123,
        0,
        139,
        58,
        64,
        162
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "ride.rider",
                "account": "ride"
              },
              {
                "kind": "account",
                "path": "ride.ride_id",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "eventAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "program"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "ride",
      "discriminator": [
        227,
        31,
        10,
        115,
        113,
        207,
        13,
        112
      ]
    },
    {
      "name": "ridesConfig",
      "discriminator": [
        165,
        111,
        90,
        94,
        214,
        243,
        47,
        142
      ]
    }
  ],
  "events": [
    {
      "name": "adminChanged",
      "discriminator": [
        232,
        34,
        31,
        226,
        62,
        18,
        19,
        114
      ]
    },
    {
      "name": "adminProposed",
      "discriminator": [
        129,
        249,
        226,
        227,
        199,
        82,
        110,
        243
      ]
    },
    {
      "name": "disputeOpened",
      "discriminator": [
        239,
        222,
        102,
        235,
        193,
        85,
        1,
        214
      ]
    },
    {
      "name": "offerMade",
      "discriminator": [
        11,
        5,
        86,
        210,
        3,
        4,
        25,
        154
      ]
    },
    {
      "name": "pauseChanged",
      "discriminator": [
        238,
        188,
        213,
        78,
        134,
        209,
        178,
        218
      ]
    },
    {
      "name": "rideBooked",
      "discriminator": [
        125,
        228,
        53,
        129,
        4,
        140,
        134,
        22
      ]
    },
    {
      "name": "rideClosed",
      "discriminator": [
        74,
        201,
        59,
        220,
        61,
        105,
        19,
        19
      ]
    },
    {
      "name": "rideMoved",
      "discriminator": [
        10,
        30,
        201,
        110,
        211,
        151,
        121,
        88
      ]
    },
    {
      "name": "ridePaid",
      "discriminator": [
        115,
        250,
        87,
        46,
        232,
        88,
        212,
        171
      ]
    },
    {
      "name": "rideSettled",
      "discriminator": [
        147,
        166,
        132,
        241,
        229,
        70,
        246,
        239
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidState",
      "msg": "The ride is not in a state that allows this"
    },
    {
      "code": 6001,
      "name": "unauthorized",
      "msg": "Signer not authorized for this action"
    },
    {
      "code": 6002,
      "name": "paused",
      "msg": "New bookings are paused; booked rides are not affected"
    },
    {
      "code": 6003,
      "name": "tooEarly",
      "msg": "Too early for this action"
    },
    {
      "code": 6004,
      "name": "tooLate",
      "msg": "The time for this action has passed"
    },
    {
      "code": 6005,
      "name": "invalidFare",
      "msg": "Fare is below the minimum or above the maximum"
    },
    {
      "code": 6006,
      "name": "invalidAmount",
      "msg": "Amount must be whole cents and no more than the fare; a dispute asks for more than nothing"
    },
    {
      "code": 6007,
      "name": "offerChanged",
      "msg": "The other side's latest offer is a different amount"
    },
    {
      "code": 6008,
      "name": "termsMismatch",
      "msg": "Fare or terms differ from what the driver agreed to"
    },
    {
      "code": 6009,
      "name": "invalidTerms",
      "msg": "The terms hash is empty"
    },
    {
      "code": 6010,
      "name": "wrongMint",
      "msg": "Mint is not the configured USDC mint"
    },
    {
      "code": 6011,
      "name": "invalidKey",
      "msg": "Key is empty or not allowed in this role"
    },
    {
      "code": 6012,
      "name": "nothingDue",
      "msg": "Nothing is owed to this side"
    },
    {
      "code": 6013,
      "name": "stillOwed",
      "msg": "A side has not been paid yet"
    },
    {
      "code": 6014,
      "name": "invalidDestination",
      "msg": "The token account may not receive this payout"
    },
    {
      "code": 6015,
      "name": "payerAccountMissing",
      "msg": "The vault holds extra tokens; pass the payer's token account"
    },
    {
      "code": 6016,
      "name": "wrongDecimals",
      "msg": "The mint does not have the 6 decimals of USDC"
    },
    {
      "code": 6017,
      "name": "wrongDispute",
      "msg": "The verdict is for another dispute"
    }
  ],
  "types": [
    {
      "name": "adminChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "previous",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "adminProposed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "proposed",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "disputeOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "by",
            "type": "pubkey"
          },
          {
            "name": "asked",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "offerMade",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "by",
            "type": "pubkey"
          },
          {
            "name": "refund",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "party",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "rider"
          },
          {
            "name": "driver"
          }
        ]
      }
    },
    {
      "name": "pauseChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "admin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "ride",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "version",
            "type": "u8"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "driver",
            "type": "pubkey"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "rideId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "termsHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "fare",
            "type": "u64"
          },
          {
            "name": "state",
            "type": {
              "defined": {
                "name": "rideState"
              }
            }
          },
          {
            "name": "bookedAt",
            "type": "i64"
          },
          {
            "name": "acceptedAt",
            "type": "i64"
          },
          {
            "name": "arrivedAt",
            "type": "i64"
          },
          {
            "name": "startedAt",
            "type": "i64"
          },
          {
            "name": "endedAt",
            "type": "i64"
          },
          {
            "name": "endedByTimeout",
            "type": "bool"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "settledAt",
            "type": "i64"
          },
          {
            "name": "riderOffer",
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "driverOffer",
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "highestDriverOffer",
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "riderDue",
            "type": "u64"
          },
          {
            "name": "driverDue",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "rideBooked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "driver",
            "type": "pubkey"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "fare",
            "type": "u64"
          },
          {
            "name": "termsHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "bookedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "rideClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "rideMoved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "from",
            "type": {
              "defined": {
                "name": "rideState"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "rideState"
              }
            }
          },
          {
            "name": "by",
            "type": "pubkey"
          },
          {
            "name": "at",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "ridePaid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "party"
              }
            }
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "destination",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "rideSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "by",
            "type": {
              "defined": {
                "name": "settledBy"
              }
            }
          },
          {
            "name": "riderAmount",
            "type": "u64"
          },
          {
            "name": "driverAmount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rideState",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "booked"
          },
          {
            "name": "onTheWay"
          },
          {
            "name": "arrived"
          },
          {
            "name": "inTrip"
          },
          {
            "name": "ended"
          },
          {
            "name": "agreeing"
          },
          {
            "name": "panel"
          },
          {
            "name": "settled"
          },
          {
            "name": "cancelled"
          }
        ]
      }
    },
    {
      "name": "ridesConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "pendingAdmin",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "settledBy",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "cancel"
          },
          {
            "name": "rider"
          },
          {
            "name": "clock"
          },
          {
            "name": "agreement"
          },
          {
            "name": "panel"
          },
          {
            "name": "fallback"
          },
          {
            "name": "concession"
          }
        ]
      }
    }
  ]
};
