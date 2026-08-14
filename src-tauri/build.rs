fn main() {
    // Rebuild the Windows executable resources whenever the application icon changes.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
