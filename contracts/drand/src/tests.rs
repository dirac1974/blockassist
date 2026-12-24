use super::*;
use ark_bn254::{Fq2, G2Affine};
use serde_json::Value;
use solana_program::hash::hashv;

fn vectors() -> Value {
    serde_json::from_str(include_str!("vectors.json")).unwrap()
}

fn bytes<const N: usize>(v: &Value) -> [u8; N] {
    let hex = v.as_str().unwrap();
    assert_eq!(hex.len(), 2 * N);
    std::array::from_fn(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap())
}

fn round(v: &Value) -> u64 {
    v["round"].as_str().unwrap().parse().unwrap()
}

#[test]
fn accepts_the_recorded_beacons() {
    for beacon in vectors()["beacons"].as_array().unwrap() {
        let signature = bytes(&beacon["signature"]);
        assert_eq!(verify(round(beacon), &signature), Ok(()));
        assert_eq!(randomness(&signature), bytes::<32>(&beacon["randomness"]));
    }
}

#[test]
fn rejects_a_beacon_under_any_other_round() {
    for beacon in vectors()["beacons"].as_array().unwrap() {
        let signature = bytes(&beacon["signature"]);
        for other in [0, round(beacon) - 1, round(beacon) + 1, round(beacon).swap_bytes(), u64::MAX] {
            assert_eq!(verify(other, &signature), Err(Rejected::NotTheSignature), "{other}");
        }
    }
}

#[test]
fn rejects_every_changed_signature() {
    let rejected = &vectors()["rejected"];
    for case in rejected["signatures"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let expected = match name {
            "negated point"
            | "the generator, on the curve but no signature"
            | "the hashed message itself"
            | "another key, secret 7" => Rejected::NotTheSignature,
            _ => Rejected::NotAPoint,
        };
        assert_eq!(verify(round(rejected), &bytes(&case["signature"])), Err(expected), "{name}");
    }
}

#[test]
fn rejects_every_single_flipped_bit() {
    let beacon = &vectors()["beacons"][1];
    for bit in 0..512 {
        let mut signature: [u8; 64] = bytes(&beacon["signature"]);
        signature[bit / 8] ^= 1 << (bit % 8);
        assert_eq!(verify(round(beacon), &signature), Err(Rejected::NotAPoint), "bit {bit}");
    }
}

#[test]
fn hashes_rounds_like_the_reference() {
    for case in vectors()["rounds"].as_array().unwrap() {
        assert_eq!(hash_round(round(case)), Ok(bytes(&case["point"])));
    }
}

#[test]
fn maps_field_elements_like_the_reference() {
    for case in vectors()["maps"].as_array().unwrap() {
        let u = read(&bytes::<32>(&case["u"])).unwrap();
        assert_eq!(map_to_curve(&u), Ok(bytes(&case["point"])), "{}", case["u"]);
    }
}

/// drand's chain hash covers the key, the period, the genesis time and the network's name.
#[test]
fn the_key_belongs_to_the_evmnet_chain() {
    let group = bytes::<32>(&"cd7ad2f0e0cce5d8c288f2dd016ffe7bc8dc88dbb229b3da2b6ad736490dfed6".into());
    let chain = bytes::<32>(&"04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3".into());
    let info = hashv(&[
        &3u32.to_be_bytes(),
        &1_727_521_075i64.to_be_bytes(),
        &PUBLIC_KEY,
        &group,
        b"evmnet",
    ]);
    assert_eq!(info.to_bytes(), chain);
}

#[test]
fn both_g2_points_are_in_the_group() {
    for point in [PUBLIC_KEY, G2_GENERATOR] {
        let at = |i: usize| read(&point[32 * i..32 * i + 32]).unwrap();
        let point = G2Affine::new_unchecked(Fq2::new(at(1), at(0)), Fq2::new(at(3), at(2)));
        assert!(point.is_on_curve() && point.is_in_correct_subgroup_assuming_on_curve());
    }
}
