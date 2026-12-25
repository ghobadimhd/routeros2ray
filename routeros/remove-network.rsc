# Apply after stopping and removing the container entry.
# First remove each provider with its own Removal commands. External files stay on disk.
/ip/firewall/nat/remove [find where comment~"^DLX "]
/ip/firewall/filter/remove [find where chain=forward and jump-target=dlx-forward and comment~"^DLX "]
/ip/firewall/filter/remove [find where chain=dlx-forward and comment~"^DLX "]
/routing/rule/remove [find where comment~"^DLX "]
/ip/route/remove [find where comment~"^DLX " and (routing-table=dlx-lte7 or routing-table=dlx-lte9)]
/routing/table/remove [find where name=dlx-lte7 or name=dlx-lte9]
/ip/address/remove [find where interface=br-dlx and comment="DLX container gateway"]
/interface/bridge/port/remove [find where bridge=br-dlx and interface=veth-dlx]
/interface/veth/remove [find where name=veth-dlx]
/interface/bridge/remove [find where name=br-dlx]
