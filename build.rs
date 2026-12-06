extern crate napi_build;

use std::{env, path::Path, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("wasi") {
        setup_wasi();
    } else {
        napi_build::setup();
    }
}

/// Mirror `napi-build 2.3.2`'s WASI setup for emnapi v1, but skip manually
/// passing `crt1-reactor.o` on Rust 1.100+ where `rustc` already links it
/// (rust-lang/rust#161421), avoiding `duplicate symbol: _initialize`.
fn setup_wasi() {
    println!("cargo:rerun-if-env-changed=DEBUG_GENERATED_CODE");
    println!("cargo:rerun-if-env-changed=TYPE_DEF_TMP_PATH");
    println!("cargo:rerun-if-env-changed=CARGO_CFG_NAPI_RS_CLI_VERSION");
    println!("cargo::rerun-if-env-changed=NAPI_DEBUG_GENERATED_CODE");
    println!("cargo::rerun-if-env-changed=NAPI_TYPE_DEF_TMP_FOLDER");
    println!(
        "cargo::rerun-if-env-changed=NAPI_FORCE_BUILD_{}",
        env::var("CARGO_PKG_NAME")
            .expect("CARGO_PKG_NAME is not set")
            .to_uppercase()
            .replace('-', "_")
    );

    let link_dir = env::var("EMNAPI_LINK_DIR").expect("EMNAPI_LINK_DIR must be set");
    println!("cargo:rerun-if-env-changed=EMNAPI_LINK_DIR");
    println!("cargo:rerun-if-env-changed=RUSTC");
    println!("cargo:rerun-if-env-changed=WASI_SDK_PATH");
    println!("cargo:rustc-link-search={link_dir}");
    println!("cargo:rustc-link-lib=static=emnapi-basic-mt");
    println!("cargo:rustc-link-arg=--export=malloc");
    println!("cargo:rustc-link-arg=--export=free");
    println!("cargo:rustc-link-arg=--export=napi_register_wasm_v1");
    println!("cargo:rustc-link-arg=--export-if-defined=node_api_module_get_api_version_v1");
    println!("cargo:rustc-link-arg=--export-table");
    println!("cargo:rustc-link-arg=--export=emnapi_async_worker_create");
    println!("cargo:rustc-link-arg=--export=emnapi_async_worker_init");
    println!("cargo:rustc-link-arg=--export=emnapi_thread_crashed");
    println!("cargo:rustc-link-arg=--import-memory");
    println!("cargo:rustc-link-arg=--import-undefined");
    println!("cargo:rustc-link-arg=--max-memory=4294967296");
    println!("cargo:rustc-link-arg=-zstack-size=64000000");
    println!("cargo:rustc-link-arg=--no-check-features");

    let rustc_path = env::var("RUSTC").expect("RUSTC must be set by Cargo");
    if !rustc_links_reactor_crt(&rustc_path) {
        let target = env::var("TARGET").expect("TARGET must be set by Cargo");
        let crt_reactor_path = Path::new(&rustc_path)
            .parent()
            .and_then(|p| p.parent())
            .map_or_else(
                || Path::new("").to_path_buf(),
                |p| {
                    p.join("lib")
                        .join("rustlib")
                        .join(target)
                        .join("lib")
                        .join("self-contained")
                        .join("crt1-reactor.o")
                },
            );
        if crt_reactor_path.exists() {
            println!("cargo:rustc-link-arg={}", crt_reactor_path.display());
            println!("cargo:rustc-link-arg=--export=_initialize");
        } else {
            println!(
                "cargo:warning=crt1-reactor.o not found at {}, the multi-threaded runtime may not be initialized correctly",
                crt_reactor_path.display()
            );
        }
    }

    if let Ok(wasi_sdk_path) = env::var("WASI_SDK_PATH") {
        println!(
            "cargo:rustc-link-search={wasi_sdk_path}/share/wasi-sysroot/lib/wasm32-wasip1-threads"
        );
        let setjmp_static_lib = Path::new(&wasi_sdk_path)
            .join("share")
            .join("wasi-sysroot")
            .join("lib")
            .join("wasm32-wasip1-threads")
            .join("libsetjmp.a");
        if setjmp_static_lib.exists() {
            println!("cargo:rustc-link-lib=static=setjmp");
        }
    }
}

fn rustc_links_reactor_crt(rustc: &str) -> bool {
    let Ok(output) = Command::new(rustc).arg("--version").output() else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let version = String::from_utf8_lossy(&output.stdout);
    // Example: "rustc 1.100.1 (20ddd0171 2026-11-25)"
    let Some(ver) = version.split_whitespace().nth(1) else {
        return false;
    };
    let mut parts = ver.split('.');
    let Some(major) = parts.next().and_then(|s| s.parse::<u32>().ok()) else {
        return false;
    };
    let Some(minor) = parts
        .next()
        .and_then(|s| s.split('-').next())
        .and_then(|s| s.parse::<u32>().ok())
    else {
        return false;
    };
    (major, minor) >= (1, 100)
}
