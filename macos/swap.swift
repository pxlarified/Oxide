import Darwin

let args = CommandLine.arguments
let mode = args[3] == "replace" ? RENAME_SWAP : RENAME_EXCL
if renamex_np(args[1], args[2], UInt32(mode)) != 0 {
    perror("Installing Oxide")
    exit(1)
}
