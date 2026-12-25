# Apply after stopping and removing the container entry.
# First remove each provider with its own Removal commands. External files stay on disk.
/ip/firewall/nat/remove [find where comment~"^RouterOS2Ray "]
/ip/firewall/filter/remove [find where chain=forward and jump-target=routeros2ray-forward and comment~"^RouterOS2Ray "]
/ip/firewall/filter/remove [find where chain=routeros2ray-forward and comment~"^RouterOS2Ray "]
/routing/rule/remove [find where comment~"^RouterOS2Ray "]
/ip/route/remove [find where comment~"^RouterOS2Ray " and (routing-table=routeros2ray-lte7 or routing-table=routeros2ray-lte9)]
/routing/table/remove [find where name=routeros2ray-lte7 or name=routeros2ray-lte9]
/ip/address/remove [find where interface=br-routeros2ray and comment="RouterOS2Ray container gateway"]
/interface/bridge/port/remove [find where bridge=br-routeros2ray and interface=veth-routeros2ray]
/interface/veth/remove [find where name=veth-routeros2ray]
/interface/bridge/remove [find where name=br-routeros2ray]
