import AppKit
import UniformTypeIdentifiers

private struct State: Decodable {
    let version, subtitle, destination, sourceName, sourcePath, installed: String
    let primary, launch, confirmation, status, progress: String
}

private func run(_ action: String, source: String?, stopFile: URL? = nil, update: ((String, Double) -> Void)? = nil) throws -> Data {
    let process = Process()
    let resources = Bundle.main.resourceURL!
    process.executableURL = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/node")
    process.arguments = [resources.appendingPathComponent("install.mjs").path, action]
    var environment = ProcessInfo.processInfo.environment
    environment["OXIDE_SOURCE"] = source
    environment["OXIDE_STOP_FILE"] = stopFile?.path
    process.environment = environment
    let pipe = Pipe()
    if action == "status" {
        process.standardOutput = pipe
    } else {
        process.standardOutput = FileHandle.nullDevice
    }
    process.standardError = pipe
    try process.run()
    var data = Data()
    var pending = Data()
    while true {
        let chunk = pipe.fileHandleForReading.availableData
        if chunk.isEmpty { break }
        pending.append(chunk)
        while let end = pending.firstIndex(of: 10) {
            let line = pending[...end]
            let fields = String(decoding: line.dropLast(), as: UTF8.self).split(separator: "\t")
            if let update, fields.count == 3, fields[0] == "OXIDE_PROGRESS", let value = Double(fields[1]) {
                update(String(fields[2]), value)
            } else {
                data.append(line)
            }
            pending.removeSubrange(...end)
        }
    }
    data.append(pending)
    process.waitUntilExit()
    if process.terminationStatus != 0 {
        let message = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        throw NSError(domain: "Oxide", code: Int(process.terminationStatus),
                      userInfo: [NSLocalizedDescriptionKey: message])
    }
    return data
}

@MainActor
private final class Installer: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 350),
                                  styleMask: [.titled, .closable, .miniaturizable],
                                  backing: .buffered, defer: false)
    private let version = NSTextField(labelWithString: "")
    private let subtitle = NSTextField(labelWithString: "")
    private let installed = NSTextField(labelWithString: "")
    private let sourceName = NSTextField(labelWithString: "")
    private let sourcePath = NSTextField(labelWithString: "")
    private let destination = NSTextField(wrappingLabelWithString: "")
    private let status = NSTextField(wrappingLabelWithString: "")
    private let progress = NSProgressIndicator()
    private let browse = NSButton(title: "Browse", target: nil, action: #selector(chooseSource))
    private let install = NSButton(title: "Install", target: nil, action: #selector(apply))
    private let remove = NSButton(title: "Uninstall", target: nil, action: #selector(uninstall))
    private let launch = NSButton(title: "Launch Discord", target: nil, action: #selector(openApp))
    private var state: State?
    private var source: String?
    private var busy = false
    private var stopFile: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        window.title = "Oxide"
        window.delegate = self
        window.isReleasedWhenClosed = false
        let title = NSTextField(labelWithString: "Oxide")
        title.font = .boldSystemFont(ofSize: 28)
        let icon = NSImageView(image: NSApp.applicationIconImage)
        icon.imageScaling = .scaleProportionallyUpOrDown
        icon.widthAnchor.constraint(equalToConstant: 56).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 56).isActive = true
        let heading = column([NSStackView(views: [title, version]), subtitle])
        let header = NSStackView(views: [icon, heading, NSView(), installed])
        let label = NSTextField(labelWithString: "Phoenix source")
        label.font = .boldSystemFont(ofSize: 13)
        sourceName.font = label.font
        sourcePath.lineBreakMode = .byTruncatingMiddle
        sourcePath.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for field in [version, subtitle, sourcePath, destination] { field.textColor = .secondaryLabelColor }
        let picker = NSStackView(views: [column([sourceName, sourcePath]), NSView(), browse])
        picker.edgeInsets = NSEdgeInsets(top: 12, left: 12, bottom: 12, right: 12)
        picker.wantsLayer = true
        picker.layer?.cornerRadius = 9
        picker.layer?.backgroundColor = NSColor.labelColor.withAlphaComponent(0.06).cgColor
        progress.style = .bar
        progress.isIndeterminate = true
        progress.isDisplayedWhenStopped = false
        install.keyEquivalent = "\r"
        install.bezelColor = NSColor(srgbRed: 0.24, green: 0.47, blue: 0.39, alpha: 1)
        remove.hasDestructiveAction = true
        for button in [browse, remove, launch, install] { button.target = self }
        remove.isHidden = true
        launch.isHidden = true
        let actions = NSStackView(views: [remove, NSView(), launch, install])
        let rows: [NSView] = [header, label, picker, destination, status, progress, actions]
        let stack = column(rows)
        stack.spacing = 14
        stack.setCustomSpacing(6, after: label)
        stack.setCustomSpacing(20, after: header)
        stack.edgeInsets = NSEdgeInsets(top: 24, left: 26, bottom: 24, right: 26)
        for row in rows { row.widthAnchor.constraint(equalToConstant: 508).isActive = true }
        window.contentView = stack
        window.setContentSize(stack.fittingSize)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        change("status")
        checkOxideUpdate()
    }

    private func column(_ views: [NSView]) -> NSStackView {
        let stack = NSStackView(views: views)
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 3
        return stack
    }

    private func refresh(_ info: State) {
        state = info
        version.stringValue = info.version
        subtitle.stringValue = info.subtitle
        destination.stringValue = info.destination
        installed.stringValue = info.installed
        sourceName.stringValue = info.sourceName
        sourcePath.stringValue = info.sourcePath
        sourcePath.toolTip = info.sourcePath
        browse.title = source == nil ? "Browse" : "Reset"
        install.title = info.primary
        launch.isHidden = info.launch.isEmpty
        remove.isHidden = info.installed.isEmpty
    }

    private func change(_ action: String) {
        guard !busy else { return }
        busy = true
        for button in [browse, remove, launch, install] { button.isEnabled = false }
        let token = action == "install" ? FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString) : nil
        stopFile = token
        if token != nil {
            install.title = "Stop"
            install.isEnabled = true
        }
        progress.startAnimation(nil)
        status.stringValue = action == "install" ? state!.progress :
            action == "uninstall" ? "Removing Oxide..." : "Checking installation..."
        let selected = source
        Task {
            do {
                let (info, notice) = try await Task.detached {
                    var notice = ""
                    if action != "status" {
                        let result = try run(action, source: selected, stopFile: token) { label, percent in
                            DispatchQueue.main.sync {
                                if label.hasPrefix("Finishing installation") {
                                    self.install.isEnabled = false
                                    self.install.title = self.state!.primary
                                } else if !self.install.isEnabled { return }
                                self.status.stringValue = label
                                self.progress.isIndeterminate = percent < 0
                                self.progress.doubleValue = max(0, percent)
                                self.progress.startAnimation(nil)
                            }
                        }
                        notice = String(decoding: result, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                    let data = try run("status", source: action == "status" ? selected : nil)
                    return (try JSONDecoder().decode(State.self, from: data), notice)
                }.value
                if action != "status" { source = nil }
                refresh(info)
                let guidance = notice.isEmpty ? "Open User Settings to manage mods." : notice
                status.stringValue = action == "install" ? "Oxide is ready. " + guidance :
                    action == "uninstall" ? "Oxide was removed." : info.status
            } catch {
                status.stringValue = error.localizedDescription.hasSuffix("Installation stopped.")
                    ? "Installation stopped." : error.localizedDescription
            }
            if let token {
                try? FileManager.default.removeItem(at: token)
                stopFile = nil
                install.title = state!.primary
            }
            busy = false
            progress.isIndeterminate = true
            progress.stopAnimation(nil)
            for button in [browse, remove, launch, install] { button.isEnabled = state != nil }
            window.setContentSize(window.contentView!.fittingSize)
        }
    }

    @objc private func chooseSource() {
        if source == nil {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.applicationBundle]
            panel.message = "Select Discord Development.app"
            guard panel.runModal() == .OK else { return }
            source = panel.url?.path
        } else {
            source = nil
        }
        change("status")
    }

    @objc private func apply() {
        guard let stopFile else { return change("install") }
        do {
            try Data().write(to: stopFile, options: .withoutOverwriting)
            install.isEnabled = false
            status.stringValue = "Stopping..."
        } catch {
            status.stringValue = error.localizedDescription
        }
    }

    @objc private func uninstall() {
        guard let info = state else { return }
        let alert = NSAlert()
        alert.messageText = "Uninstall Oxide?"
        alert.informativeText = info.confirmation
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Uninstall").hasDestructiveAction = true
        if alert.runModal() == .alertSecondButtonReturn { change("uninstall") }
    }

    @objc private func openApp() {
        guard let info = state else { return }
        if !NSWorkspace.shared.open(URL(fileURLWithPath: info.launch)) {
            status.stringValue = "Could not open Discord Oxide. Quit Discord and try again."
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool { !busy }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        busy ? .terminateCancel : .terminateNow
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@main
enum OxideInstaller {
    @MainActor static func main() {
        let app = NSApplication.shared
        let installer = Installer()
        app.setActivationPolicy(.regular)
        app.delegate = installer
        withExtendedLifetime(installer) { app.run() }
    }
}
