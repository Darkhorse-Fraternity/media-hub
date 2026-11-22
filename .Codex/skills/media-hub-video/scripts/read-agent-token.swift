import Foundation
import Security

let services: Set<String> = [
    "media-hub-agent-token-server-growup",
    "media-hub-agent-token-megafeis",
]
guard CommandLine.arguments.count == 2, services.contains(CommandLine.arguments[1]) else {
    fputs("Choose a configured Media Hub Agent Keychain service\n", stderr)
    exit(1)
}

let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrAccount as String: NSUserName(),
    kSecAttrService as String: CommandLine.arguments[1],
    kSecReturnData as String: true,
    kSecMatchLimit as String: kSecMatchLimitOne,
]

var result: CFTypeRef?
let status = SecItemCopyMatching(query as CFDictionary, &result)
guard status == errSecSuccess,
      let data = result as? Data,
      let token = String(data: data, encoding: .utf8),
      token.hasPrefix("mh_agent_") else {
    fputs("Media Hub Agent Token is unavailable\n", stderr)
    exit(1)
}

print(token)
