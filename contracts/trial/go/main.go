// Temporary: the points drand's own library signs, to compare with contracts/drand.
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strconv"

	"github.com/drand/kyber"
	"github.com/drand/kyber/pairing/bn254"
	"github.com/drand/kyber/sign/bls"
	"golang.org/x/crypto/sha3"
)

type item struct{ Round, Signature, Point, Name string }

func check(ok bool, what string) {
	if !ok {
		fmt.Println("DIFFERS:", what)
		os.Exit(1)
	}
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func digest(round uint64) []byte {
	h := sha3.NewLegacyKeccak256()
	_ = binary.Write(h, binary.BigEndian, round)
	return h.Sum(nil)
}

func main() {
	suite := bn254.NewSuite()
	suite.SetDomainG1([]byte("BLS_SIG_BN254G1_XMD:KECCAK-256_SVDW_RO_NUL_"))
	hash := func(round uint64) kyber.Point {
		return suite.G1().Point().(interface{ Hash([]byte) kyber.Point }).Hash(digest(round))
	}
	var v struct {
		Beacons, Rounds []item
		Rejected        struct {
			Round      string
			Signatures []item
		}
	}
	if err := json.Unmarshal(must(os.ReadFile(os.Args[1])), &v); err != nil {
		panic(err)
	}
	key := suite.G2().Point()
	if err := key.UnmarshalBinary(must(hex.DecodeString(os.Args[2]))); err != nil {
		panic(err)
	}
	scheme := bls.NewSchemeOnG1(suite)
	for _, b := range v.Beacons {
		r := must(strconv.ParseUint(b.Round, 10, 64))
		check(scheme.Verify(key, digest(r), must(hex.DecodeString(b.Signature))) == nil, "beacon "+b.Round)
		check(scheme.Verify(key, digest(r+1), must(hex.DecodeString(b.Signature))) != nil, "wrong round "+b.Round)
	}
	for _, c := range v.Rounds {
		got := must(hash(must(strconv.ParseUint(c.Round, 10, 64))).MarshalBinary())
		check(hex.EncodeToString(got) == c.Point, "round "+c.Round)
	}
	r := must(strconv.ParseUint(v.Rejected.Round, 10, 64))
	for _, c := range v.Rejected.Signatures {
		sig := must(hex.DecodeString(c.Signature))
		fmt.Printf("drand's library on %q: %v\n", c.Name, scheme.Verify(key, digest(r), sig))
		if c.Name == "another key, secret 7" {
			seven := suite.G1().Point().Mul(suite.G1().Scalar().SetInt64(7), hash(r))
			check(bytes.Equal(must(seven.MarshalBinary()), sig), c.Name)
		}
	}
	points := map[string]string{}
	for i := uint64(0); i < 3000; i++ {
		round := 1 + i*7919
		points[strconv.FormatUint(round, 10)] = hex.EncodeToString(must(hash(round).MarshalBinary()))
	}
	if err := os.WriteFile(os.Args[3], must(json.Marshal(points)), 0o600); err != nil {
		panic(err)
	}
	fmt.Println("drand's library agrees on", len(v.Beacons), "beacons and", len(v.Rounds), "hashed rounds")
}
