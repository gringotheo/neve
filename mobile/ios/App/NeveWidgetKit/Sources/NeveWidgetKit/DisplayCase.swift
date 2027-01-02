import Foundation

// Same rule as the site: double spaces cleaned, and a name M sends entirely in capitals is
// shown in normal case, same words.

private let keptCapitals: Set<String> = ["P+R", "ESRF", "PEM", "ABB", "SARL", "EDF", "SNCF", "CHU", "ZI", "ZA", "ZAC", "IUT", "CEA", "ILL", "EMBL", "TER", "TGV", "RD", "RN", "MG"]
private let smallWords: Set<String> = ["de", "du", "des", "d", "le", "la", "les", "l", "et", "en", "sur", "sous", "aux", "au", "à"]
private let separators: Set<Character> = [" ", "-", "'", "’", "/", "(", ")", "[", "]", ",", "."]

public func cleanName(_ name: String) -> String {
    displayCase(name.split(whereSeparator: { $0.isWhitespace }).joined(separator: " "))
}

func displayCase(_ text: String) -> String {
    let hasLetter = text.lowercased() != text.uppercased()
    if !hasLetter || text != text.uppercased() { return text }
    var result = ""
    var word = ""
    var first = true
    func flush() {
        if word.isEmpty { return }
        defer { word = "" }
        if word.lowercased() == word.uppercased() {
            result += word
            return
        }
        let isFirst = first
        first = false
        if keptCapitals.contains(word) || word.contains(where: { $0.isNumber }) {
            result += word
            return
        }
        let lower = word.lowercased(with: Locale(identifier: "fr_FR"))
        if !isFirst && smallWords.contains(lower) {
            result += lower
        } else {
            result += lower.prefix(1).uppercased(with: Locale(identifier: "fr_FR")) + lower.dropFirst()
        }
    }
    for character in text {
        if separators.contains(character) {
            flush()
            result.append(character)
        } else {
            word.append(character)
        }
    }
    flush()
    return result
}
