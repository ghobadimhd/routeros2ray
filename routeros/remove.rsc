# Stop routeros2ray and wait for stopped first.
/container/remove [find where name=routeros2ray]
/container/mounts/remove [find where list=ROUTEROS2RAY]
/ip/firewall/nat/remove [find where comment~"^RouterOS2Ray "]
/ip/firewall/filter/remove [find where comment~"^RouterOS2Ray "]
