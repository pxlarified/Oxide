import AppKit

// Tint the graphite background with oxidized copper. Keep Discord's white glyph and shading.
func tint(_ value: Int) -> (UInt8, UInt8, UInt8) {
    let stops = [(0, 0, 0, 0), (40, 76, 148, 132), (56, 110, 197, 159), (180, 180, 180, 180)]
    for (a, b) in zip(stops, stops.dropFirst()) where value <= b.0 {
        func blend(_ x: Int, _ y: Int) -> UInt8 {
            UInt8(x + (y - x) * (value - a.0) / (b.0 - a.0))
        }
        return (blend(a.1, b.1), blend(a.2, b.2), blend(a.3, b.3))
    }
    return (UInt8(value), UInt8(value), UInt8(value))
}

let palette = (0...255).map(tint)
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
for file in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
    where file.pathExtension == "png" {
    let data = try Data(contentsOf: file)
    guard let bitmap = NSBitmapImageRep(data: data), bitmap.bitsPerSample == 8,
          bitmap.samplesPerPixel == 4, !bitmap.isPlanar, !bitmap.bitmapFormat.contains(.alphaFirst),
          let pixels = bitmap.bitmapData else { fatalError("Expected RGBA icon at \(file)") }
    for y in 0..<bitmap.pixelsHigh {
        for x in 0..<bitmap.pixelsWide {
            let pixel = pixels + y * bitmap.bytesPerRow + x * 4
            guard pixel[3] > 128 else { continue }
            let brightness = Int(pixel[1])
            if brightness < 180 {
                (pixel[0], pixel[1], pixel[2]) = palette[brightness]
            }
        }
    }
    guard let png = bitmap.representation(using: .png, properties: [:]) else { fatalError("Cannot encode \(file)") }
    try png.write(to: file)
}
