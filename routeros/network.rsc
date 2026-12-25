# Apply once from a local WinBox terminal, in Safe Mode, after reading the runbook.
:if ([:len [/interface find where name="br-dlx" or name="veth-dlx"]] != 0) do={ :error "DLX interface already exists" }
:if ([:len [/ip/firewall/filter find where chain=forward and action=jump and jump-target=home-input]] != 1) do={ :error "Expected one home-input forward jump" }
:if ([:len [/ip/firewall/nat find where chain=srcnat and action=masquerade and comment="defconf: masquerade"]] != 1) do={ :error "Expected one existing masquerade rule" }

/interface/bridge/add name=br-dlx protocol-mode=none comment="DLX private container bridge"
/interface/veth/add name=veth-dlx address=172.31.208.2/29 gateway=172.31.208.1 dhcp=no
/interface/bridge/port/add bridge=br-dlx interface=veth-dlx comment="DLX container port"
/ip/address/add address=172.31.208.1/29 interface=br-dlx comment="DLX container gateway"

/routing/rule/add interface=br-dlx dst-address=192.168.88.0/24 action=lookup-only-in-table table=main comment="DLX replies and direct traffic to LAN"

/ip/firewall/filter/add chain=dlx-forward action=drop connection-state=invalid comment="DLX drop invalid"
/ip/firewall/filter/add chain=dlx-forward action=accept connection-state=established,related comment="DLX established before FastTrack"
/ip/firewall/filter/add chain=dlx-forward action=accept in-interface=br-dlx out-interface=bridge src-address=172.31.208.2 dst-address=192.168.88.0/24 comment="DLX direct LAN destinations"
/ip/firewall/filter/add chain=dlx-forward action=drop comment="DLX drop other container forwarding"
/ip/firewall/filter/add chain=forward in-interface=br-dlx action=jump jump-target=dlx-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="DLX jump from container"
/ip/firewall/filter/add chain=forward out-interface=br-dlx action=jump jump-target=dlx-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="DLX jump to container"

