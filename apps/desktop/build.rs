// The version the app shows is the release's: CI sets ZOREL_VERSION to the tag (package.ts passes it on to the build), so
// the binary says the version it was packaged as. Without it (a dev build), the package's own version (Cargo.toml).
fn main() {
    println!("cargo:rerun-if-env-changed=ZOREL_VERSION");
    let version = std::env::var("ZOREL_VERSION")
        .ok()
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| std::env::var("CARGO_PKG_VERSION").unwrap_or_default());
    println!("cargo:rustc-env=ZOREL_VERSION={version}");
}
