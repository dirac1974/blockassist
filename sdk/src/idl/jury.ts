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
      "name": "acceptApprover",
      "discriminator": [
        105,
        133,
        86,
        138,
        149,
        210,
        229,
        73
      ],
      "accounts": [
        {
          "name": "newApprover",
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
      "name": "addToPool",
      "discriminator": [
        138,
        192,
        217,
        186,
        40,
        124,
        140,
        203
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
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "pool.epoch",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "previous",
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "list",
          "type": {
            "defined": {
              "name": "list"
            }
          }
        },
        {
          "name": "keys",
          "type": {
            "vec": "pubkey"
          }
        }
      ]
    },
    {
      "name": "approvePool",
      "discriminator": [
        48,
        238,
        167,
        120,
        0,
        44,
        59,
        29
      ],
      "accounts": [
        {
          "name": "approver",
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
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "pool.epoch",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "previous",
          "optional": true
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
          "name": "content",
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
      "name": "claimSeat",
      "discriminator": [
        47,
        217,
        3,
        139,
        51,
        238,
        55,
        107
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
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
          "writable": true
        },
        {
          "name": "claims",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "reviewer"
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
      "args": []
    },
    {
      "name": "closeClaims",
      "discriminator": [
        118,
        193,
        228,
        27,
        108,
        156,
        187,
        106
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "claims",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "claims.reviewer",
                "account": "claims"
              }
            ]
          }
        },
        {
          "name": "payer",
          "writable": true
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
          "writable": true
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
      "name": "closePool",
      "discriminator": [
        140,
        189,
        209,
        23,
        239,
        62,
        239,
        11
      ],
      "accounts": [
        {
          "name": "signer",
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
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "pool.epoch",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "nextPool",
          "optional": true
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
      "name": "drawPanel",
      "discriminator": [
        220,
        133,
        115,
        121,
        118,
        184,
        138,
        66
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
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
          "name": "ride"
        },
        {
          "name": "pool"
        },
        {
          "name": "nextPool",
          "optional": true
        },
        {
          "name": "previous",
          "optional": true
        },
        {
          "name": "panel",
          "writable": true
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
          "name": "round",
          "type": "u8"
        },
        {
          "name": "signature",
          "type": {
            "array": [
              "u8",
              64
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
          "name": "panel"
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
          "name": "approver",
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
      "name": "proposeApprover",
      "discriminator": [
        4,
        245,
        239,
        150,
        184,
        185,
        142,
        52
      ],
      "accounts": [
        {
          "name": "approver",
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
          "name": "newApprover",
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
      "name": "releaseClaim",
      "discriminator": [
        109,
        194,
        80,
        47,
        30,
        93,
        16,
        253
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "panel"
        },
        {
          "name": "ride",
          "docs": [
            "Any account if the panel is gone."
          ]
        },
        {
          "name": "claims",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "claims.reviewer",
                "account": "claims"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "seatPanel",
      "discriminator": [
        185,
        181,
        11,
        2,
        158,
        232,
        78,
        229
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "panel",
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
      "name": "startPool",
      "discriminator": [
        220,
        195,
        251,
        224,
        68,
        190,
        216,
        185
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
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "config.pools_posted",
                "account": "juryConfig"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "submitPool",
      "discriminator": [
        138,
        6,
        64,
        197,
        135,
        17,
        242,
        41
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
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "pool.epoch",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "previous",
          "optional": true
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
          "name": "eligibility",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "claims",
      "discriminator": [
        145,
        206,
        157,
        143,
        3,
        32,
        10,
        146
      ]
    },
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
      "name": "pool",
      "discriminator": [
        241,
        154,
        109,
        4,
        17,
        177,
        109,
        188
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
      "name": "approverChanged",
      "discriminator": [
        30,
        180,
        107,
        39,
        95,
        205,
        189,
        25
      ]
    },
    {
      "name": "approverProposed",
      "discriminator": [
        247,
        109,
        182,
        26,
        100,
        109,
        95,
        172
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
      "name": "panelDrawn",
      "discriminator": [
        165,
        19,
        185,
        162,
        177,
        32,
        193,
        198
      ]
    },
    {
      "name": "panelSeated",
      "discriminator": [
        108,
        95,
        14,
        105,
        170,
        151,
        123,
        9
      ]
    },
    {
      "name": "poolClosed",
      "discriminator": [
        106,
        46,
        29,
        231,
        42,
        44,
        73,
        119
      ]
    },
    {
      "name": "poolPosted",
      "discriminator": [
        14,
        60,
        234,
        75,
        148,
        157,
        92,
        217
      ]
    },
    {
      "name": "poolSubmitted",
      "discriminator": [
        254,
        137,
        29,
        20,
        68,
        225,
        220,
        85
      ]
    },
    {
      "name": "seatClaimed",
      "discriminator": [
        252,
        5,
        62,
        111,
        207,
        187,
        140,
        97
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
      "name": "invalidList",
      "msg": "Keys must be in ascending order without repeats, riders before drivers"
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
    },
    {
      "code": 6011,
      "name": "wrongBeacon",
      "msg": "Not the drand signature that decides this round"
    },
    {
      "code": 6012,
      "name": "wrongPool",
      "msg": "Not the lists that were public when the ride was booked"
    },
    {
      "code": 6013,
      "name": "poolTooSmall",
      "msg": "Each list needs at least 20 people"
    },
    {
      "code": 6014,
      "name": "poolPosted",
      "msg": "These lists are posted and can no longer change"
    },
    {
      "code": 6015,
      "name": "wrongPreviousPanel",
      "msg": "A redraw needs the panel of the round before"
    },
    {
      "code": 6016,
      "name": "tooEarly",
      "msg": "Too early for this action"
    },
    {
      "code": 6017,
      "name": "alreadyClaimed",
      "msg": "This seat was already claimed"
    },
    {
      "code": 6018,
      "name": "alreadySeated",
      "msg": "The panel is already seated"
    },
    {
      "code": 6019,
      "name": "tooManySeats",
      "msg": "At most two seats at once and four in 30 days"
    },
    {
      "code": 6020,
      "name": "nothingToRelease",
      "msg": "No claim here to release"
    },
    {
      "code": 6021,
      "name": "poolSubmitted",
      "msg": "The operator has submitted these lists and they can no longer change"
    },
    {
      "code": 6022,
      "name": "wrongPreviousPool",
      "msg": "Not the lists posted right before these"
    },
    {
      "code": 6023,
      "name": "tooManyChanges",
      "msg": "At most a tenth of each list may join and a tenth leave per posting"
    },
    {
      "code": 6024,
      "name": "wrongContent",
      "msg": "Not the content that was submitted"
    },
    {
      "code": 6025,
      "name": "approverNotSeparate",
      "msg": "The approver must not be the operator or the admin"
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
      "name": "approverChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "previous",
            "type": "pubkey"
          },
          {
            "name": "approver",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "approverProposed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "approver",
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
      "name": "claim",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "panel",
            "type": "pubkey"
          },
          {
            "name": "claimedAt",
            "type": "i64"
          },
          {
            "name": "busyUntil",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "claims",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "reviewer",
            "type": "pubkey"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "latest",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "claim"
                  }
                },
                4
              ]
            }
          },
          {
            "name": "bump",
            "type": "u8"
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
            "name": "approver",
            "type": "pubkey"
          },
          {
            "name": "pendingApprover",
            "type": "pubkey"
          },
          {
            "name": "poolsPosted",
            "type": "u64"
          },
          {
            "name": "oldestPool",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "list",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "riders"
          },
          {
            "name": "drivers"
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
            "name": "round",
            "type": "u8"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "pool",
            "type": "u64"
          },
          {
            "name": "beacon",
            "type": "u64"
          },
          {
            "name": "redrawBeacon",
            "type": "u64"
          },
          {
            "name": "invited",
            "type": {
              "array": [
                "pubkey",
                10
              ]
            }
          },
          {
            "name": "claimed",
            "type": {
              "array": [
                "bool",
                10
              ]
            }
          },
          {
            "name": "fifthIsRider",
            "type": "bool"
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
            "name": "claimDeadline",
            "type": "i64"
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
          },
          {
            "name": "round",
            "type": "u8"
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
      "name": "panelDrawn",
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
            "name": "pool",
            "type": "u64"
          },
          {
            "name": "beacon",
            "type": "u64"
          },
          {
            "name": "invited",
            "type": {
              "array": [
                "pubkey",
                10
              ]
            }
          },
          {
            "name": "fifthIsRider",
            "type": "bool"
          },
          {
            "name": "claimDeadline",
            "type": "i64"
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
      "name": "panelSeated",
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
          }
        ]
      }
    },
    {
      "name": "pool",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "epoch",
            "type": "u64"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "riders",
            "type": "u32"
          },
          {
            "name": "drivers",
            "type": "u32"
          },
          {
            "name": "keptRiders",
            "type": "u32"
          },
          {
            "name": "keptDrivers",
            "type": "u32"
          },
          {
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "eligibility",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "content",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "postedAt",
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
      "name": "poolClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "epoch",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "poolPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "epoch",
            "type": "u64"
          },
          {
            "name": "riders",
            "type": "u32"
          },
          {
            "name": "drivers",
            "type": "u32"
          },
          {
            "name": "postedAt",
            "type": "i64"
          },
          {
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "approver",
            "type": "pubkey"
          },
          {
            "name": "eligibility",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "content",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "poolSubmitted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "epoch",
            "type": "u64"
          },
          {
            "name": "riders",
            "type": "u32"
          },
          {
            "name": "drivers",
            "type": "u32"
          },
          {
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "content",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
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
      "name": "seatClaimed",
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
            "name": "invite",
            "type": "u8"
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
