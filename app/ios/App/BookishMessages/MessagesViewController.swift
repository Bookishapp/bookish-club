import UIKit
import Messages

/// Real club cards start in the Bookish app. This panel previews them, opens them, and offers stickers.
/// It never sends a card itself, because it has no club details and could only send made-up ones.
final class MessagesViewController: MSMessagesAppViewController {
    private var kind: CardKind = .rsvp
    private var invalidSelection = false
    private var showingStickers = false
    private var openedOldCard = false
    private var serverResource: MessageResource?
    private let serverPanel = UIStackView()
    private let serverTitle = UILabel()
    private let serverNote = UILabel()
    private var previewRows: [UIView] = []
    private let stickerPicker = StickerPickerViewController()
    private let content = UIStackView()
    private let noteLabel = UILabel()
    private let preview = UIImageView()
    private let statusLabel = UILabel()
    private let wordmark = UIImageView(image: UIImage(named: "BookishWordmark"))
    private let openClub = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = BookishTheme.cream
        BookishTheme.paperBackground(in: view, oxblood: true)
        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scroll)
        content.axis = .vertical; content.spacing = 8; content.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(content)
        NSLayoutConstraint.activate([
            scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor, constant: 20),
            content.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor, constant: -20),
            content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 8),
            content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            content.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -40)
        ])
        wordmark.contentMode = .scaleAspectFit
        wordmark.accessibilityLabel = "Bookish"; wordmark.isAccessibilityElement = true
        wordmark.widthAnchor.constraint(equalToConstant: 56).isActive = true
        wordmark.heightAnchor.constraint(equalToConstant: 18).isActive = true
        let menu = UIButton(type: .system)
        menu.setImage(UIImage(systemName: "ellipsis.circle.fill"), for: .normal)
        menu.tintColor = BookishTheme.card
        menu.accessibilityLabel = "Choose a Bookish card"
        menu.showsMenuAsPrimaryAction = true
        menu.menu = UIMenu(children: [
            // Bookmarks is left out, because the app has no bookmarks card to share.
            UIAction(title: "RSVP") { [weak self] _ in self?.choose(.rsvp) },
            UIAction(title: "Book vote") { [weak self] _ in self?.choose(.vote) },
            UIAction(title: "Stickers") { [weak self] _ in self?.choose(nil) }
        ])
        let header = UIStackView(arrangedSubviews: [wordmark, UIView(), menu])
        header.axis = .horizontal; header.spacing = 6
        content.addArrangedSubview(header)

        serverPanel.axis = .vertical; serverPanel.spacing = 18
        for (text, type) in [(serverTitle, BookishTheme.TypeStyle.title), (serverNote, .body)] {
            configure(text, style: type); text.textColor = BookishTheme.card; serverPanel.addArrangedSubview(text)
        }
        let open = UIButton(type: .system); style(open)
        open.setTitle("Open Bookish", for: .normal)
        open.addTarget(self, action: #selector(openServerResource), for: .touchUpInside)
        serverPanel.addArrangedSubview(open)
        serverPanel.isHidden = true
        content.addArrangedSubview(serverPanel)

        configure(noteLabel, style: .button)
        noteLabel.textColor = BookishTheme.card; noteLabel.textAlignment = .center
        // A flat picture, so nothing on it looks ready to tap.
        preview.contentMode = .scaleAspectFit
        size(preview.heightAnchor.constraint(equalToConstant: 144))
        preview.isAccessibilityElement = true; preview.accessibilityTraits = .image
        style(openClub)
        openClub.setTitle("Open Bookish to pick your club", for: .normal)
        openClub.addTarget(self, action: #selector(openOwnClub), for: .touchUpInside)
        previewRows = [noteLabel, preview, openClub]
        previewRows.forEach(content.addArrangedSubview)
        configure(statusLabel, style: .caption); statusLabel.textColor = BookishTheme.card
        content.addArrangedSubview(statusLabel)

        addChild(stickerPicker)
        content.addArrangedSubview(stickerPicker.view)
        stickerPicker.view.heightAnchor.constraint(greaterThanOrEqualToConstant: 360).isActive = true
        let stickerHeight = stickerPicker.view.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor, constant: -100)
        stickerHeight.priority = .defaultHigh; stickerHeight.isActive = true
        stickerPicker.didMove(toParent: self)
        render()
    }

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        loadViewIfNeeded()
        if let message = conversation.selectedMessage {
            select(message, openServer: serverResource?.url != message.url)
        } else { serverResource = nil; invalidSelection = false; openedOldCard = false; render() }
    }

    override func didSelect(_ message: MSMessage, conversation: MSConversation) { select(message) }

    private func select(_ message: MSMessage, openServer: Bool = true) {
        loadViewIfNeeded()
        serverResource = nil; showingStickers = false; invalidSelection = false; openedOldCard = false
        // Club cards are never revealed inline.
        if let url = message.url, let resource = try? MessageResource.decode(url: url) {
            serverResource = resource; render()
            if openServer { openServerResource() }
            return
        }
        // Cards sent from this panel by earlier versions carry sample details, so they open as a preview.
        if let url = message.url, let decoded = try? MessageState.decode(url: url) { kind = decoded.kind; openedOldCard = true }
        else { invalidSelection = true }
        render()
    }

    @objc private func openServerResource() {
        guard let resource = serverResource else { return }
        extensionContext?.open(resource.appURL) { [weak self] opened in
            DispatchQueue.main.async {
                self?.setStatus(opened ? "It's open in Bookish." : "Open Bookish from your Home Screen, then tap this card again.")
            }
        }
    }

    @objc private func openOwnClub() {
        let tab: String
        switch kind { case .rsvp: tab = "meeting"; case .vote: tab = "vote"; case .bookmarks: tab = "log" }
        extensionContext?.open(URL(string: "bookish://widget/\(tab)")!) { [weak self] opened in
            guard !opened else { return }
            DispatchQueue.main.async { self?.setStatus("Open Bookish from your Home Screen, then pick your club.") }
        }
    }

    private func choose(_ card: CardKind?) {
        serverResource = nil; invalidSelection = false; openedOldCard = false
        showingStickers = card == nil
        if let card = card { kind = card }
        render()
    }

    private func render() {
        guard isViewLoaded else { return }
        let bookmark = serverResource?.kind == .bookmark
        serverTitle.text = bookmark ? "A bookmark, sealed for you" : "Open your club in Bookish"
        // Which edition a friend has isn't known here, so this promises no page.
        serverNote.text = bookmark ? "Open Bookish and sign in. It opens once you're far enough along in the book." : "Sign in to see today's details."
        serverPanel.isHidden = serverResource == nil
        serverPanel.spacing = serverPanel.isHidden ? 0 : 18
        // Taken out rather than hidden, because its own layout can't shrink to nothing.
        if showingStickers { content.addArrangedSubview(stickerPicker.view) } else { stickerPicker.view.removeFromSuperview() }
        let showsPreview = serverResource == nil && !showingStickers
        previewRows.forEach { $0.isHidden = !showsPreview }
        preview.isHidden = !showsPreview || invalidSelection
        noteLabel.text = invalidSelection ? "This card can't be opened by this version of Bookish." 
            : openedOldCard ? "This was an example card. Replies aren't saved in Bookish." : "Just an example"
        if !preview.isHidden {
            preview.image = CardRenderer.image(for: MessageState.sample(kind: kind))
            preview.accessibilityLabel = "Example \(BookishTheme.title(for: kind)) card"
        }
        statusLabel.text = nil
    }

    private func configure(_ label: UILabel, style: BookishTheme.TypeStyle) {
        label.font = BookishTheme.font(style); label.textColor = BookishTheme.ink
        label.numberOfLines = 0; label.adjustsFontForContentSizeCategory = true
    }
    private func style(_ button: UIButton) {
        var config = UIButton.Configuration.filled()
        config.baseBackgroundColor = BookishTheme.green
        config.baseForegroundColor = BookishTheme.card
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var result = incoming; result.font = BookishTheme.font(.button); return result
        }
        config.cornerStyle = .capsule; config.contentInsets = NSDirectionalEdgeInsets(top: 13, leading: 16, bottom: 13, trailing: 16)
        button.configuration = config; button.titleLabel?.numberOfLines = 0
        button.titleLabel?.adjustsFontForContentSizeCategory = true
        size(button.heightAnchor.constraint(greaterThanOrEqualToConstant: 48))
    }
    /// Just under required, so a hidden row can collapse to nothing in the stack.
    private func size(_ constraint: NSLayoutConstraint) {
        constraint.priority = UILayoutPriority(999); constraint.isActive = true
    }
    private func setStatus(_ text: String) {
        statusLabel.text = text; UIAccessibility.post(notification: .announcement, argument: text)
    }
}
