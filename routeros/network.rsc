# Apply once from a local WinBox terminal, in Safe Mode, after reading the runbook.
:if ([:len [/interface find where name="br-routeros2ray" or name="veth-routeros2ray"]] != 0) do={ :error "RouterOS2Ray interface already exists" }
:if ([:len [/ip/firewall/filter find where chain=forward and action=jump and jump-target=home-input]] != 1) do={ :error "Expected one home-input forward jump" }
:if ([:len [/ip/firewall/nat find where chain=srcnat and action=masquerade and comment="defconf: masquerade"]] != 1) do={ :error "Expected one existing masquerade rule" }

/interface/bridge/add name=br-routeros2ray protocol-mode=none comment="RouterOS2Ray private container bridge"
/interface/veth/add name=veth-routeros2ray address=172.31.208.2/29 gateway=172.31.208.1 dhcp=no
/interface/bridge/port/add bridge=br-routeros2ray interface=veth-routeros2ray comment="RouterOS2Ray container port"
/ip/address/add address=172.31.208.1/29 interface=br-routeros2ray comment="RouterOS2Ray container gateway"

/routing/rule/add interface=br-routeros2ray dst-address=192.168.88.0/24 action=lookup-only-in-table table=main comment="RouterOS2Ray replies and direct traffic to LAN"

/ip/firewall/filter/add chain=routeros2ray-forward action=drop connection-state=invalid comment="RouterOS2Ray drop invalid"
/ip/firewall/filter/add chain=routeros2ray-forward action=accept connection-state=established,related comment="RouterOS2Ray established before FastTrack"
/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface=br-routeros2ray out-interface=bridge src-address=172.31.208.2 dst-address=192.168.88.0/24 comment="RouterOS2Ray direct LAN destinations"
/ip/firewall/filter/add chain=routeros2ray-forward action=drop comment="RouterOS2Ray drop other container forwarding"
/ip/firewall/filter/add chain=forward in-interface=br-routeros2ray action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump from container"
/ip/firewall/filter/add chain=forward out-interface=br-routeros2ray action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump to container"

