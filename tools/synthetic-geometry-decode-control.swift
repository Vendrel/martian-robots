// Decode a control JPEG into a letterboxed square gray8 buffer (default 256).
import AppKit
import Foundation
guard (3...4).contains(CommandLine.arguments.count), let data = try? Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])), let bitmap = NSBitmapImageRep(data: data), bitmap.pixelsWide > 0, bitmap.pixelsHigh > 0 else { fatalError("Expected a valid control image") }
let size = CommandLine.arguments.count == 4 ? (Int(CommandLine.arguments[3]) ?? 0) : 256
guard size > 0 && size <= 2048 else { fatalError("Invalid output size") }
let scale = min(Double(size)/Double(bitmap.pixelsWide),Double(size)/Double(bitmap.pixelsHigh))
let offsetX=(Double(size)-Double(bitmap.pixelsWide)*scale)/2, offsetY=(Double(size)-Double(bitmap.pixelsHigh)*scale)/2
var output = Data(count: size * size)
output.withUnsafeMutableBytes { raw in
  let bytes = raw.bindMemory(to: UInt8.self)
  for y in 0..<size { for x in 0..<size {
    let sx=Int((Double(x)-offsetX)/scale), sy=Int((Double(y)-offsetY)/scale)
    if Double(x)<offsetX || Double(y)<offsetY || sx>=bitmap.pixelsWide || sy>=bitmap.pixelsHigh { bytes[y*size+x]=0; continue }
    let color = bitmap.colorAt(x: sx, y: sy)!.usingColorSpace(.deviceRGB)!
    bytes[y*size+x] = UInt8(max(0,min(255,Int((color.redComponent * 0.2126 + color.greenComponent * 0.7152 + color.blueComponent * 0.0722)*255))))
  } }
}
try output.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
