name = "Dieci-Faust/fwcheck_policy"

version = "0.1.0"

readme = "MOONCAKES.md"

repository = "https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds"

license = "MIT"

keywords = [ "firewall", "iptables", "cidr" ]

description = "Compare IPv4 TCP policy verification reports by source range, access change and violation origin."

preferred_target = "wasm"

import {
  "Dieci-Faust/moon_fwcheck@0.3.0",
  "tc-adventureking/ipset@0.3.4",
}
