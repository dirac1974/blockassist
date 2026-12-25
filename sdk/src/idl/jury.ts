/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/jury.json`.
 */
export type Jury = {
  "address": "kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ",
  "metadata": {
    "name": "jury",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "BlockAssist jury program"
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
      "name": "acceptOperator",
      "discriminator": [
        216,
        185,
        116,
        130,
        254,
        55,
        57,
        128
      ],
      "accounts": [
        {
          "name": "newOperator",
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
      "name": "closePanel",
      "discriminator": [
        190,
        56,
        162,
        180,
        74,
        67,
        155,
        170
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "panel",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "panel.ride",
                "account": "panel"
              },
              {
                "kind": "account",
                "path": "panel.disputed_at",
                "account": "panel"
              }
            ]
          }
        },
        {
          "name": "ride"
        },
        {
          "name": "payer",
          "writable": true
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
      "name": "commitVote",
      "discriminator": [
        134,
        97,
        90,
        126,
        91,
        66,
        16,
        26
      ],
      "accounts": [
        {
          "name": "reviewer",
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
          "name": "panel",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "panel.ride",
                "account": "panel"
              },
              {
                "kind": "account",
                "path": "panel.disputed_at",
                "account": "panel"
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
          "name": "commitment",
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
      "name": "finalizePanel",
      "discriminator": [
        187,
        231,
        174,
        224,
        26,
        89,
        204,
        54
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "ride",
          "writable": true
        },
        {
          "name": "panel",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "account",
                "path": "ride.disputed_at",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "resolver",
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
            ]
          }
        },
        {
          "name": "ridesEventAuthority",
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
            ],
            "program": {
              "kind": "account",
              "path": "ridesProgram"
            }
          }
        },
        {
          "name": "ridesProgram",
          "address": "kCG8Utmwj5MosjYfAB4BdDM8LkgxTz2PAWtmm1c5bQq"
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
          "name": "program",
          "address": "kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ"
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
        },
        {
          "name": "operator",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "openPanel",
      "discriminator": [
        61,
        85,
        149,
        153,
        44,
        63,
        27,
        170
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "config"
          ]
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
          "name": "ride"
        },
        {
          "name": "panel",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "account",
                "path": "ride.disputed_at",
                "account": "ride"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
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
          "name": "reviewers",
          "type": {
            "array": [
              "pubkey",
              5
            ]
          }
        }
      ]
    },
    {
      "name": "openVote",
      "discriminator": [
        133,
        238,
        51,
        215,
        163,
        13,
        5,
        110
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "panel",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "panel.ride",
                "account": "panel"
              },
              {
                "kind": "account",
                "path": "panel.disputed_at",
                "account": "panel"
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
          "name": "seat",
          "type": "u8"
        },
        {
          "name": "vote",
          "type": "u8"
        },
        {
          "name": "salt",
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
      "name": "proposeOperator",
      "discriminator": [
        42,
        183,
        138,
        176,
        225,
        0,
        30,
        34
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
          "name": "newOperator",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "redrawPanel",
      "discriminator": [
        31,
        22,
        142,
        95,
        249,
        14,
        153,
        134
      ],
      "accounts": [
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "config"
          ]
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
          "name": "ride"
        },
        {
          "name": "panel",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  110,
                  101,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "ride"
              },
              {
                "kind": "account",
                "path": "ride.disputed_at",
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
          "name": "reviewers",
          "type": {
            "array": [
              "pubkey",
              5
            ]
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "juryConfig",
      "discriminator": [
        236,
        124,
        211,
        3,
        39,
        73,
        129,
        73
      ]
    },
    {
      "name": "panel",
      "discriminator": [
        223,
        223,
        14,
        220,
        233,
        57,
        156,
        38
      ]
    },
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
      "name": "operatorChanged",
      "discriminator": [
        231,
        79,
        62,
        226,
        190,
        139,
        176,
        51
      ]
    },
    {
      "name": "operatorProposed",
      "discriminator": [
        67,
        39,
        20,
        67,
        243,
        168,
        163,
        30
      ]
    },
    {
      "name": "panelClosed",
      "discriminator": [
        113,
        26,
        126,
        21,
        187,
        42,
        161,
        42
      ]
    },
    {
      "name": "panelDecided",
      "discriminator": [
        216,
        211,
        51,
        201,
        135,
        172,
        217,
        194
      ]
    },
    {
      "name": "panelOpened",
      "discriminator": [
        5,
        168,
        8,
        118,
        77,
        35,
        230,
        165
      ]
    },
    {
      "name": "voteOpened",
      "discriminator": [
        183,
        93,
        205,
        75,
        114,
        121,
        216,
        251
      ]
    },
    {
      "name": "voteSealed",
      "discriminator": [
        33,
        191,
        66,
        236,
        53,
        220,
        158,
        81
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Signer not authorized for this action"
    },
    {
      "code": 6001,
      "name": "invalidKey",
      "msg": "Key must not be the default (all-zero) pubkey"
    },
    {
      "code": 6002,
      "name": "rideNotWaiting",
      "msg": "The ride is not waiting for this panel"
    },
    {
      "code": 6003,
      "name": "invalidReviewer",
      "msg": "Reviewers must be five different people with no part in the ride, its panel or its operation"
    },
    {
      "code": 6004,
      "name": "tooLate",
      "msg": "The time for this action has passed"
    },
    {
      "code": 6005,
      "name": "stillVoting",
      "msg": "The panel has not finished"
    },
    {
      "code": 6006,
      "name": "alreadyVoted",
      "msg": "This vote was already given"
    },
    {
      "code": 6007,
      "name": "invalidVote",
      "msg": "The vote does not match what was sealed"
    },
    {
      "code": 6008,
      "name": "belowQuorum",
      "msg": "Fewer than three reviewers named a refund"
    },
    {
      "code": 6009,
      "name": "hasVerdict",
      "msg": "The panel reached a verdict"
    },
    {
      "code": 6010,
      "name": "noRedrawLeft",
      "msg": "The panel was already drawn again once"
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
      "name": "juryConfig",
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
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "pendingOperator",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "operatorChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "previous",
            "type": "pubkey"
          },
          {
            "name": "operator",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "operatorProposed",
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
      "name": "panel",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "reviewers",
            "type": {
              "array": [
                "pubkey",
                5
              ]
            }
          },
          {
            "name": "commitments",
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    32
                  ]
                },
                5
              ]
            }
          },
          {
            "name": "votes",
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "commitDeadline",
            "type": "i64"
          },
          {
            "name": "openingDeadline",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "panelClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "panelDecided",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "votes",
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "riderBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "panelOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "reviewers",
            "type": {
              "array": [
                "pubkey",
                5
              ]
            }
          },
          {
            "name": "commitDeadline",
            "type": "i64"
          },
          {
            "name": "openingDeadline",
            "type": "i64"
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
      "name": "voteOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "seat",
            "type": "u8"
          },
          {
            "name": "vote",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "voteSealed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ride",
            "type": "pubkey"
          },
          {
            "name": "disputedAt",
            "type": "i64"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "seat",
            "type": "u8"
          }
        ]
      }
    }
  ]
};
