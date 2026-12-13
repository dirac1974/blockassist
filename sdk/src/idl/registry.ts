/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/registry.json`.
 */
export type Registry = {
  "address": "kC9z6fbEeRvdHpJQMGngBkBfrdYFbR3wqpkmKyx8RbR",
  "metadata": {
    "name": "registry",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "BlockAssist assistant registry program"
  },
  "instructions": [
    {
      "name": "registerAssistant",
      "discriminator": [
        177,
        18,
        179,
        100,
        44,
        167,
        205,
        225
      ],
      "accounts": [
        {
          "name": "assistant",
          "writable": true,
          "signer": true
        },
        {
          "name": "profile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  115,
                  115,
                  105,
                  115,
                  116,
                  97,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "assistant"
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
          "name": "metadataHash",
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
      "name": "updateProfile",
      "discriminator": [
        98,
        67,
        99,
        206,
        86,
        115,
        175,
        1
      ],
      "accounts": [
        {
          "name": "assistant",
          "signer": true,
          "relations": [
            "profile"
          ]
        },
        {
          "name": "profile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  115,
                  115,
                  105,
                  115,
                  116,
                  97,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "assistant"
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
          "name": "metadataHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "active",
          "type": "bool"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "assistantProfile",
      "discriminator": [
        60,
        78,
        35,
        105,
        72,
        93,
        145,
        14
      ]
    }
  ],
  "events": [
    {
      "name": "assistantRegistered",
      "discriminator": [
        39,
        14,
        146,
        35,
        38,
        19,
        140,
        68
      ]
    },
    {
      "name": "assistantUpdated",
      "discriminator": [
        96,
        156,
        48,
        218,
        21,
        51,
        82,
        204
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Signer not authorized for this action"
    }
  ],
  "types": [
    {
      "name": "assistantProfile",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "assistant",
            "type": "pubkey"
          },
          {
            "name": "metadataHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "active",
            "type": "bool"
          },
          {
            "name": "registeredAt",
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
      "name": "assistantRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "assistant",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "assistantUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "assistant",
            "type": "pubkey"
          },
          {
            "name": "active",
            "type": "bool"
          }
        ]
      }
    }
  ]
};
