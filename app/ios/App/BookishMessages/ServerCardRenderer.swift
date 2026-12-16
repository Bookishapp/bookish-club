import UIKit
import CoreText

/// Shared letters draw only the public title and reading marker.
enum ServerCardRenderer {
    private static let cream = UIColor(red: 255/255, green: 253/255, blue: 255/255, alpha: 1)
    private static let paper = UIColor(red: 247/255, green: 244/255, blue: 247/255, alpha: 1)
    private static let ink = UIColor(red: 53/255, green: 24/255, blue: 44/255, alpha: 1)
    private static let wine = UIColor(red: 73/255, green: 13/255, blue: 43/255, alpha: 1)
    private static let muted = UIColor(red: 104/255, green: 83/255, blue: 101/255, alpha: 1)
    private static let green = UIColor(red: 16/255, green: 73/255, blue: 63/255, alpha: 1)
    private static let pink = UIColor(red: 255/255, green: 171/255, blue: 201/255, alpha: 1)
    private static let butter = UIColor(red: 255/255, green: 196/255, blue: 218/255, alpha: 1)

    private static let registeredFonts: Void = {
        for name in ["YoungSerif-Regular", "Manrope-SemiBold", "Manrope-ExtraBold"] {
            if let url = Bundle.main.url(forResource: name, withExtension: "ttf", subdirectory: "Fonts") {
                CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            }
        }
    }()
    static func image(for card: ServerMessageCard) -> UIImage {
        _ = registeredFonts
        if card.kind != .take { return v3Image(card) }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        return UIGraphicsImageRenderer(size: CGSize(width: 600, height: 400), format: format).image { _ in
            if let envelope = UIImage(named: "RoseLetter") {
                envelope.draw(in: CGRect(x: 0, y: 0, width: 600, height: 400))
            } else {
                pink.setFill()
                UIBezierPath(roundedRect: CGRect(x: 0, y: 0, width: 600, height: 400), cornerRadius: 24).fill()
                text("Sealed in Bookish", x: 70, y: 245, width: 460, height: 48, size: 32, bold: true, center: true)
            }
            let marker = card.didNotFinish == true ? "Open when you finish" : "Open on page \(card.page ?? 0)"
            text(card.title, x: 126, y: 51, width: 348, height: 39, size: 23, color: wine, bold: true, center: true)
            text(marker, x: 139, y: 92, width: 322, height: 56, size: 32, color: ink, serif: true, center: true)
        }
    }
    private static func v3Image(_ card: ServerMessageCard) -> UIImage {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: 600, height: 450), format: format).image { _ in
            paper.setFill(); UIBezierPath(rect: CGRect(x: 0, y: 0, width: 600, height: 450)).fill()
            if card.kind == .meeting {
                let date = card.startsAt.flatMap(ServerMessageCard.date)
                let day = DateFormatter(); day.locale = Locale(identifier: "en_US"); day.dateFormat = "EEEE, MMM d"
                CardRenderer.header(title: card.title, eyebrow: date.map { day.string(from: $0).uppercased() } ?? "CLUB NIGHT", detail: "", kind: .rsvp)
                CardRenderer.text("Are you coming?", CGRect(x: 28, y: 233, width: 544, height: 46), size: 35, serif: true)
                for (i, pair) in [("I'm in", card.counts?.yes ?? 0), ("Maybe", card.counts?.maybe ?? 0), ("Can't", card.counts?.cant ?? 0)].enumerated() {
                    let rect = CGRect(x: 28 + i * 181, y: 291, width: 169, height: 66)
                    CardRenderer.pill(rect, fill: i == 0 ? green : paper, border: i != 0)
                    CardRenderer.text("\(pair.0) · \(pair.1)", rect.insetBy(dx: 5, dy: 18), size: 24, bold: true, color: i == 0 ? paper : ink, center: true)
                }
                CardRenderer.text("\(card.counts?.yes ?? 0) in, \(card.counts?.maybe ?? 0) maybe", CGRect(x: 28, y: 391, width: 285, height: 35), size: 23, color: muted)
                CardRenderer.text("Bring list: \(card.openItems.count) open", CGRect(x: 310, y: 391, width: 266, height: 35), size: 23, bold: true, color: green, center: true)
            } else {
                CardRenderer.header(title: "Next book vote", eyebrow: "EVERYONE GETS A SAY", detail: "", kind: .vote)
                let total = max(1, card.options.reduce(0) { $0 + $1.ballots })
                for (index, option) in card.options.enumerated() {
                    let y = CGFloat(237 + index * 45)
                    CardRenderer.text(catalog[option.bookID] ?? "Book option \(index + 1)", CGRect(x: 28, y: y, width: 430, height: 34), size: 25, serif: true)
                    CardRenderer.text("\(option.ballots)", CGRect(x: 490, y: y, width: 82, height: 34), size: 24, bold: true, color: green, center: true)
                    let width = CGFloat(option.ballots) / CGFloat(total) * 380
                    if width > 0 { CardRenderer.pill(CGRect(x: 28, y: y + 33, width: max(10, width), height: 5), fill: butter) }
                }
                CardRenderer.text("Open Bookish to vote", CGRect(x: 28, y: 419, width: 544, height: 28), size: 21, bold: true, color: green, center: true)
            }
        }
    }
    private static let catalog: [String: String] = {
        guard let url = Bundle.main.url(forResource: "books", withExtension: "json", subdirectory: "public/data"),
              let bytes = try? Data(contentsOf: url),
              let rows = try? JSONSerialization.jsonObject(with: bytes) as? [[String: Any]] else { return [:] }
        var titles: [String: String] = [:]
        for row in rows {
            if let id = row["id"] as? String, let title = row["t"] as? String { titles[id] = title }
        }
        return titles
    }()
    private static func vote(_ card: ServerMessageCard) {
        pink.withAlphaComponent(0.24).setFill(); UIBezierPath(rect: CGRect(x: 0, y: 0, width: 600, height: 124)).fill()
        text("OUR NEXT READ", x: 28, y: 23, width: 544, height: 28, size: 19, color: wine, bold: true)
        text("Pick the next book.", x: 28, y: 62, width: 544, height: 53, size: 36, serif: true)
        let total = max(1, card.options.reduce(0) { $0 + $1.ballots })
        for (index, option) in card.options.enumerated() {
            let y = CGFloat(145 + index * 85)
            let title = catalog[option.bookID] ?? "Book option \(index + 1)"
            var textX: CGFloat = 28
            // A catalog match prevents an untrusted identifier from selecting any other local file.
            if catalog[option.bookID] != nil,
               option.bookID.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil,
               let url = Bundle.main.url(forResource: option.bookID, withExtension: "jpg", subdirectory: "public/covers"),
               let cover = UIImage(contentsOfFile: url.path) {
                cover.draw(in: CGRect(x: 28, y: y - 4, width: 44, height: 68))
                textX = 91
            }
            text(title, x: textX, y: y, width: 490 - textX, height: 37, size: 25, serif: true)
            let width = CGFloat(option.ballots) / CGFloat(total) * (475 - textX)
            if width > 0 { pill(CGRect(x: textX, y: y + 43, width: max(12, width), height: 14), color: index == 0 ? butter : pink) }
            text("\(option.ballots)", x: 503, y: y + 10, width: 68, height: 32, size: 24, color: wine, bold: true, center: true)
        }
        text("\(card.status == "open" ? "Voting closes" : "Vote closed") \(formattedDate(card.closesAt))", x: 28, y: 466, width: 544, height: 30, size: 20, color: muted)
    }
    private static func meeting(_ card: ServerMessageCard) {
        let date = card.startsAt.flatMap(ServerMessageCard.date)
        let calendar = Calendar.current
        pill(CGRect(x: 28, y: 28, width: 112, height: 130), color: cream)
        wine.setFill(); UIBezierPath(rect: CGRect(x: 28, y: 28, width: 112, height: 34)).fill()
        let month = DateFormatter(); month.dateFormat = "MMM"
        text(date.map { month.string(from: $0).uppercased() } ?? "CLUB", x: 36, y: 35, width: 96, height: 27, size: 18, color: paper, bold: true, center: true)
        text(date.map { String(calendar.component(.day, from: $0)) } ?? "", x: 35, y: 78, width: 98, height: 67, size: 43, color: wine, bold: true, center: true)
        text("CLUB NIGHT", x: 164, y: 29, width: 408, height: 30, size: 19, color: wine, bold: true)
        text(card.title, x: 164, y: 70, width: 408, height: 94, size: 34, serif: true)
        text(formattedDate(card.startsAt), x: 28, y: 185, width: 544, height: 35, size: 24, color: muted)
        for (index, pair) in [("Going", card.counts?.yes ?? 0), ("Maybe", card.counts?.maybe ?? 0), ("Can't", card.counts?.cant ?? 0)].enumerated() {
            let rect = CGRect(x: 28 + index * 186, y: 242, width: 172, height: 64)
            pill(rect, color: index == 0 ? green : cream)
            text("\(pair.0) · \(pair.1)", x: rect.minX + 5, y: rect.minY + 19, width: 162, height: 35, size: 22, color: index == 0 ? paper : ink, bold: true, center: true)
        }
        text(card.openItems.first.map { "Bring list: \($0.label) still open" } ?? "A place to gather and talk books.", x: 28, y: 331, width: 544, height: 35, size: 23, color: muted)
    }
    private static func formattedDate(_ raw: String?) -> String {
        guard let raw = raw, let date = ServerMessageCard.date(raw) else { return "" }
        let formatter = DateFormatter(); formatter.dateStyle = .medium; formatter.timeStyle = .short
        return formatter.string(from: date)
    }
    private static func pill(_ rect: CGRect, color: UIColor) {
        color.setFill(); UIBezierPath(roundedRect: rect, cornerRadius: min(16, rect.height / 2)).fill()
    }
    private static func text(_ value: String, x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, size: CGFloat,
                             color: UIColor = ink, bold: Bool = false, serif: Bool = false, center: Bool = false) {
        var font = UIFont(name: serif ? "YoungSerif-Regular" : bold ? "Manrope-ExtraBold" : "Manrope-SemiBold", size: size)
            ?? (serif ? UIFont(descriptor: UIFont.systemFont(ofSize: size).fontDescriptor.withDesign(.serif)!, size: size) : UIFont.systemFont(ofSize: size, weight: bold ? .bold : .medium))
        let p = NSMutableParagraphStyle(); p.lineBreakMode = .byTruncatingTail; p.alignment = center ? .center : .left
        while font.pointSize > 18 && (value as NSString).size(withAttributes: [.font: font]).width > width {
            font = font.withSize(font.pointSize - 1)
        }
        (value as NSString).draw(with: CGRect(x: x, y: y, width: width, height: height),
                                options: [.usesLineFragmentOrigin, .usesFontLeading],
                                attributes: [.font: font, .foregroundColor: color, .paragraphStyle: p], context: nil)
    }
}
