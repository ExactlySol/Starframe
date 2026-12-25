fn main() {
    let result = std::process::Command::new(std::env::var_os("RC").unwrap())
        .args(std::env::args_os().skip(1))
        .status()
        .unwrap();
    std::process::exit(result.code().unwrap_or(1))
}
