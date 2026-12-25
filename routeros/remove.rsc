# Stop lte-studio-v2 and wait for stopped first.
/container/remove [find where name=lte-studio-v2]
/container/mounts/remove [find where list=STUDIO2]
/ip/firewall/nat/remove [find where comment~"^Studio2 "]
/ip/firewall/filter/remove [find where comment~"^Studio2 "]
