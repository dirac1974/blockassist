//! One question: is this the signature the drand `evmnet` network published for this round?
//!
//! drand signs `keccak256(round as u64 big-endian)` with BLS on BN254, signature in G1, key in G2.
//! The message is hashed to the curve as in RFC 9380, suite `BN254G1_XMD:KECCAK-256_SVDW_RO_`.
//! See NOTICE for the code this is based on. Not reviewed by an outside cryptographer.

use ark_bn254::Fq;
use ark_ff::{BigInteger256, Field, MontFp, PrimeField, Zero};
use solana_program::{
    alt_bn128::{
        compression::prelude::alt_bn128_g1_decompress,
        prelude::{alt_bn128_addition, alt_bn128_pairing},
    },
    hash::hash,
    keccak,
};

#[cfg(test)]
mod tests;

/// drand's public key, as its API gives it: x imaginary, x real, y imaginary, y real.
pub const PUBLIC_KEY: [u8; 128] = [
    0x07, 0xe1, 0xd1, 0xd3, 0x35, 0xdf, 0x83, 0xfa, 0x98, 0x46, 0x20, 0x05, 0x69, 0x03, 0x72, 0xc6,
    0x43, 0x34, 0x00, 0x60, 0xd2, 0x05, 0x30, 0x6a, 0x9a, 0xa8, 0x10, 0x6b, 0x6b, 0xd0, 0xb3, 0x82,
    0x05, 0x57, 0xec, 0x32, 0xc2, 0xad, 0x48, 0x8e, 0x4d, 0x4f, 0x60, 0x08, 0xf8, 0x9a, 0x34, 0x6f,
    0x18, 0x49, 0x20, 0x92, 0xcc, 0xc0, 0xd5, 0x94, 0x61, 0x0d, 0xe2, 0x73, 0x2c, 0x8b, 0x80, 0x8f,
    0x00, 0x95, 0x68, 0x5a, 0xe3, 0xa8, 0x5b, 0xa2, 0x43, 0x74, 0x7b, 0x1b, 0x2f, 0x42, 0x60, 0x49,
    0x01, 0x0f, 0x6b, 0x73, 0xa0, 0xcf, 0x1d, 0x38, 0x93, 0x51, 0xd5, 0xaa, 0xaa, 0x10, 0x47, 0xf6,
    0x29, 0x7d, 0x3a, 0x4f, 0x97, 0x49, 0xb3, 0x3e, 0xb2, 0xd9, 0x04, 0xc9, 0xd9, 0xeb, 0xf1, 0x72,
    0x24, 0x15, 0x0d, 0xdd, 0x7a, 0xbd, 0x75, 0x67, 0xa9, 0xbe, 0xc6, 0xc7, 0x44, 0x80, 0xee, 0x0b,
];

/// The standard generator of G2 (EIP-197), in the same order.
const G2_GENERATOR: [u8; 128] = [
    0x19, 0x8e, 0x93, 0x93, 0x92, 0x0d, 0x48, 0x3a, 0x72, 0x60, 0xbf, 0xb7, 0x31, 0xfb, 0x5d, 0x25,
    0xf1, 0xaa, 0x49, 0x33, 0x35, 0xa9, 0xe7, 0x12, 0x97, 0xe4, 0x85, 0xb7, 0xae, 0xf3, 0x12, 0xc2,
    0x18, 0x00, 0xde, 0xef, 0x12, 0x1f, 0x1e, 0x76, 0x42, 0x6a, 0x00, 0x66, 0x5e, 0x5c, 0x44, 0x79,
    0x67, 0x43, 0x22, 0xd4, 0xf7, 0x5e, 0xda, 0xdd, 0x46, 0xde, 0xbd, 0x5c, 0xd9, 0x92, 0xf6, 0xed,
    0x09, 0x06, 0x89, 0xd0, 0x58, 0x5f, 0xf0, 0x75, 0xec, 0x9e, 0x99, 0xad, 0x69, 0x0c, 0x33, 0x95,
    0xbc, 0x4b, 0x31, 0x33, 0x70, 0xb3, 0x8e, 0xf3, 0x55, 0xac, 0xda, 0xdc, 0xd1, 0x22, 0x97, 0x5b,
    0x12, 0xc8, 0x5e, 0xa5, 0xdb, 0x8c, 0x6d, 0xeb, 0x4a, 0xab, 0x71, 0x80, 0x8d, 0xcb, 0x40, 0x8f,
    0xe3, 0xd1, 0xe7, 0x69, 0x0c, 0x43, 0xd3, 0x7b, 0x4c, 0xe6, 0xcc, 0x01, 0x66, 0xfa, 0x7d, 0xaa,
];

const DST: &[u8] = b"BLS_SIG_BN254G1_XMD:KECCAK-256_SVDW_RO_NUL_";
const KECCAK_BLOCK: [u8; 136] = [0; 136];

// RFC 9380 appendix F.1 for y^2 = x^3 + 3 with Z = 1.
const C1: Fq = MontFp!("4"); // g(Z)
const C2: Fq =
    MontFp!("10944121435919637611123202872628637544348155578648911831344518947322613104291"); // -Z / 2
const C3: Fq = MontFp!("8815841940592487685674414971303048083897117035520822607866"); // even root of -3 g(Z)
const C4: Fq =
    MontFp!("7296080957279758407415468581752425029565437052432607887563012631548408736189"); // -4 g(Z) / 3
const TWO_POW_192: Fq = Fq::new(BigInteger256::new([0, 0, 0, 1]));

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejected {
    /// Not one canonical, finite point of the curve.
    NotAPoint,
    /// A point, but not drand's signature of this round.
    NotTheSignature,
    /// The runtime refused an operation on values this crate computed.
    Runtime,
}

/// Accepts exactly one 64-byte string per round. That matters more here than for most signatures:
/// the draw is a hash of these bytes, so a second accepted encoding would be a second draw.
pub fn verify(round: u64, signature: &[u8; 64]) -> Result<(), Rejected> {
    check_point(signature)?;
    let message = hash_round(round)?;

    // e(signature, G2) * e(-message, key) == 1
    let mut pairs = [0u8; 384];
    pairs[..64].copy_from_slice(signature);
    pairs[64..192].copy_from_slice(&G2_GENERATOR);
    pairs[192..256].copy_from_slice(&negate(&message)?);
    pairs[256..].copy_from_slice(&PUBLIC_KEY);
    let product = alt_bn128_pairing(&pairs).map_err(|_| Rejected::Runtime)?;
    let is_one = product.len() == 32 && product[31] == 1 && product[..31].iter().all(|b| *b == 0);
    if is_one {
        Ok(())
    } else {
        Err(Rejected::NotTheSignature)
    }
}

/// The runtime reads the top bits of y as flags, so it would take a second spelling of a point.
/// G1 has cofactor 1: every point on the curve is in the group.
fn check_point(point: &[u8; 64]) -> Result<(), Rejected> {
    let x = read(&point[..32]).ok_or(Rejected::NotAPoint)?;
    let y = read(&point[32..]).ok_or(Rejected::NotAPoint)?;
    if square(&y) == curve(&x) {
        Ok(())
    } else {
        Err(Rejected::NotAPoint)
    }
}

/// The point drand signs for a round.
fn hash_round(round: u64) -> Result<[u8; 64], Rejected> {
    let message = keccak::hash(&round.to_be_bytes()).0;
    let expanded = expand(&message);
    let mut both = [0u8; 128];
    both[..64].copy_from_slice(&map_to_curve(&reduce(&expanded[..48])?)?);
    both[64..].copy_from_slice(&map_to_curve(&reduce(&expanded[48..])?)?);
    let sum = alt_bn128_addition(&both).map_err(|_| Rejected::Runtime)?;
    sum.try_into().map_err(|_| Rejected::Runtime)
}

/// RFC 9380 section 5.3.1, expand_message_xmd, for 96 bytes of Keccak-256.
fn expand(message: &[u8; 32]) -> [u8; 96] {
    let suffix = [DST.len() as u8];
    let first = keccak::hashv(&[&KECCAK_BLOCK, message, &[0, 96, 0], DST, &suffix]).0;
    let mut out = [0u8; 96];
    let mut previous = [0u8; 32];
    for (i, chunk) in out.chunks_exact_mut(32).enumerate() {
        for (byte, mask) in previous.iter_mut().zip(first) {
            *byte ^= mask;
        }
        previous = keccak::hashv(&[&previous, &[i as u8 + 1], DST, &suffix]).0;
        chunk.copy_from_slice(&previous);
    }
    out
}

/// RFC 9380 appendix F.1, map_to_curve_svdw. The names follow the RFC.
fn map_to_curve(u: &Fq) -> Result<[u8; 64], Rejected> {
    let gu = mul(&square(u), &C1);
    let tv2 = Fq::ONE + gu;
    let tv1 = Fq::ONE - gu;
    let tv3 = invert(&mul(&tv1, &tv2));
    let tv4 = mul(&mul(&mul(u, &tv1), &tv3), &C3);
    let x1 = C2 - tv4;
    let x2 = C2 + tv4;
    let x3 = Fq::ONE + mul(&square(&mul(&square(&tv2), &tv3)), &C4);

    let (x, y) = with_root(&x1)
        .or_else(|| with_root(&x2))
        .or_else(|| with_root(&x3))
        .ok_or(Rejected::Runtime)?;
    let y = if is_odd(&y) == is_odd(u) { y } else { -y };

    let mut point = [0u8; 64];
    point[..32].copy_from_slice(&write(&x));
    point[32..].copy_from_slice(&write(&y));
    Ok(point)
}

/// `x` with a square root of x^3 + 3, if there is one. A plain square root costs far more compute
/// than a transaction has; the runtime computes this one while it decompresses a point.
#[inline(never)]
fn with_root(x: &Fq) -> Option<(Fq, Fq)> {
    let point = alt_bn128_g1_decompress(&write(x)).ok()?;
    let y = read(&point[32..])?;
    // The runtime answers x = 0 with the point at infinity, which is not a root.
    (square(&y) == curve(x)).then_some((*x, y))
}

fn negate(point: &[u8; 64]) -> Result<[u8; 64], Rejected> {
    let y = read(&point[32..]).ok_or(Rejected::Runtime)?;
    let mut out = *point;
    out[32..].copy_from_slice(&write(&-y));
    Ok(out)
}

#[inline(never)]
fn curve(x: &Fq) -> Fq {
    mul(&square(x), x) + Fq::from(3u64)
}

fn is_odd(x: &Fq) -> bool {
    x.into_bigint().0[0] & 1 == 1
}

/// Zero for zero, as the RFC asks.
#[inline(never)]
fn invert(x: &Fq) -> Fq {
    x.inverse().unwrap_or_else(Fq::zero)
}

// Separate stack frames: inlined into one function these overflow the 4 KB the runtime allows.
#[inline(never)]
fn mul(a: &Fq, b: &Fq) -> Fq {
    *a * *b
}

#[inline(never)]
fn square(a: &Fq) -> Fq {
    a.square()
}

/// Up to 32 big-endian bytes; `None` for a value that is not below the field prime.
#[inline(never)]
fn read(bytes: &[u8]) -> Option<Fq> {
    let mut limbs = [0u64; 4];
    for (limb, chunk) in limbs.iter_mut().zip(bytes.rchunks_exact(8)) {
        *limb = u64::from_be_bytes(chunk.try_into().ok()?);
    }
    Fq::from_bigint(BigInteger256::new(limbs))
}

/// 48 big-endian bytes modulo the field prime.
fn reduce(bytes: &[u8]) -> Result<Fq, Rejected> {
    let (high, low) = bytes.split_at(24);
    match (read(high), read(low)) {
        (Some(high), Some(low)) => Ok(mul(&high, &TWO_POW_192) + low),
        _ => Err(Rejected::Runtime),
    }
}

#[inline(never)]
fn write(x: &Fq) -> [u8; 32] {
    let mut out = [0u8; 32];
    for (chunk, limb) in out.rchunks_exact_mut(8).zip(x.into_bigint().0) {
        chunk.copy_from_slice(&limb.to_be_bytes());
    }
    out
}

/// What drand publishes as `randomness`: SHA-256 of the signature.
pub fn randomness(signature: &[u8; 64]) -> [u8; 32] {
    hash(signature).to_bytes()
}
