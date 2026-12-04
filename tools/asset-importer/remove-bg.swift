import Foundation
import Vision
import CoreImage
import AppKit

// 批量调用 macOS Vision VNGenerateForegroundInstanceMaskRequest 精准去除器物背景并自动裁切透明白边
// 用法: remove-bg <inputPath> <outputPngPath> [<input2> <output2> ...]

let args = Array(CommandLine.arguments.dropFirst())
if args.count < 2 || args.count % 2 != 0 {
    fputs("Usage: remove-bg <in1> <out1> [<in2> <out2> ...]\n", stderr)
    exit(1)
}

let ciContext = CIContext(options: [.useSoftwareRenderer: false])

func processImage(inputPath: String, outputPath: String) -> Bool {
    let inputURL = URL(fileURLWithPath: inputPath)
    guard let ciImage = CIImage(contentsOf: inputURL) else {
        fputs("Failed to load image: \(inputPath)\n", stderr)
        return false
    }

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(ciImage: ciImage, options: [:])

    do {
        try handler.perform([request])
        guard let result = request.results?.first else {
            fputs("No foreground mask detected for: \(inputPath)\n", stderr)
            return false
        }

        let maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
        let maskCI = CIImage(cvPixelBuffer: maskBuffer)

        // 应用高质量前景遮罩提取带透明通道的器物图
        guard let blendFilter = CIFilter(name: "CIBlendWithMask") else { return false }
        let clearBg = CIImage(color: .clear).cropped(to: ciImage.extent)
        blendFilter.setValue(ciImage, forKey: kCIInputImageKey)
        blendFilter.setValue(clearBg, forKey: kCIInputBackgroundImageKey)
        blendFilter.setValue(maskCI, forKey: kCIInputMaskImageKey)

        guard let maskedOutput = blendFilter.outputImage?.cropped(to: ciImage.extent),
              let cgImage = ciContext.createCGImage(maskedOutput, from: maskedOutput.extent) else {
            fputs("Failed to render masked CGImage: \(inputPath)\n", stderr)
            return false
        }

        // 计算非透明像素紧凑外接框（保留约 3% 安全边距），去除多余透明空边
        let width = cgImage.width
        let height = cgImage.height
        let bytesPerRow = width * 4
        var raw = [UInt8](repeating: 0, count: height * bytesPerRow)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &raw,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return false }
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

        var minX = width, minY = height, maxX = -1, maxY = -1
        var opaqueCount = 0
        for y in 0..<height {
            let rowOff = y * bytesPerRow
            for x in 0..<width {
                if raw[rowOff + x * 4 + 3] >= 24 {
                    opaqueCount += 1
                    if x < minX { minX = x }
                    if x > maxX { maxX = x }
                    if y < minY { minY = y }
                    if y > maxY { maxY = y }
                }
            }
        }

        // 若前景面积异常过小（< 2%），视为扣图失败
        let totalPx = max(1, width * height)
        if maxX <= minX || maxY <= minY || Double(opaqueCount) / Double(totalPx) < 0.02 {
            fputs("Foreground too small for: \(inputPath)\n", stderr)
            return false
        }

        let pad = max(6, Int(Double(max(maxX - minX, maxY - minY)) * 0.03))
        let cropX = max(0, minX - pad)
        let cropY = max(0, minY - pad)
        let cropW = min(width - cropX, (maxX - minX + 1) + pad * 2)
        let cropH = min(height - cropY, (maxY - minY + 1) + pad * 2)

        guard let cropped = cgImage.cropping(to: CGRect(x: cropX, y: cropY, width: cropW, height: cropH)) else {
            return false
        }

        let rep = NSBitmapImageRep(cgImage: cropped)
        guard let pngData = rep.representation(using: .png, properties: [:]) else { return false }
        try pngData.write(to: URL(fileURLWithPath: outputPath))
        return true
    } catch {
        fputs("Vision error on \(inputPath): \(error)\n", stderr)
        return false
    }
}

var failed = 0
var i = 0
while i < args.count {
    let ok = processImage(inputPath: args[i], outputPath: args[i + 1])
    if ok {
        print("OK \(args[i + 1])")
    } else {
        print("FAIL \(args[i])")
        failed += 1
    }
    i += 2
}

exit(failed == args.count / 2 ? 1 : 0)
