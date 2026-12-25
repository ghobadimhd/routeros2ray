# Set the reserved administration computer's IPv4 address before importing.
:local adminIP "192.168.88.102"
:if ([:len [/file find where name="disk1/routeros2ray.tar"]] != 1) do={ :error "Missing disk1/routeros2ray.tar" }
:if ([:len [/file find where name="disk1/routeros2ray-config"]] != 1) do={ :error "Create disk1/routeros2ray-config first" }
:if ([:len [/file find where name="disk1/routeros2ray-root"]] != 0) do={ :error "Choose a fresh extraction directory" }
:if ([:len [/container find where name="routeros2ray"]] != 0) do={ :error "Already installed" }
:if ([:len [/container/mounts find where list="ROUTEROS2RAY"]] != 0) do={ :error "Mount already exists" }
:if ([:len [/ip/firewall/filter find where comment~"^RouterOS2Ray "]] != 0) do={ :error "RouterOS2Ray firewall rules already exist" }
:if ([:len [/ip/firewall/nat find where comment~"^RouterOS2Ray "]] != 0) do={ :error "RouterOS2Ray NAT rules already exist" }
:if ([:len [/interface/veth find where name="veth-routeros2ray"]] != 1) do={ :error "Install the RouterOS2Ray network first" }
:if ([:len [/ip/firewall/filter find where comment="RouterOS2Ray drop other container forwarding"]] != 1) do={ :error "Missing RouterOS2Ray filter anchor" }
:if ([:len [/ip/firewall/filter find where comment="RouterOS2Ray established before FastTrack"]] != 1) do={ :error "Missing RouterOS2Ray connection tracking rule" }
:if ([:len [/ip/firewall/filter find where chain=input and action=jump and jump-target=home-input]] != 1) do={ :error "Missing home-input rule" }
/ip/firewall/filter/add chain=input action=drop in-interface=br-routeros2ray place-before=[find where chain=input and action=jump and jump-target=home-input] comment="RouterOS2Ray block router access"
/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface=bridge out-interface=br-routeros2ray src-address=$adminIP dst-address=172.31.208.2 protocol=tcp dst-port=8090 connection-state=new,established place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI admin"
/ip/firewall/filter/add chain=routeros2ray-forward action=drop in-interface=bridge out-interface=br-routeros2ray dst-address=172.31.208.2 protocol=tcp dst-port=8090 place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI deny"
/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface=bridge out-interface=br-routeros2ray src-address=192.168.88.0/24 dst-address=172.31.208.2 protocol=tcp dst-port=2080-2095 connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray TCP listeners"
/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface=bridge out-interface=br-routeros2ray src-address=192.168.88.0/24 dst-address=172.31.208.2 protocol=udp dst-port=2080-2095 connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray UDP listeners"
/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface=bridge src-address=192.168.88.0/24 dst-address=192.168.88.1 protocol=tcp dst-port=2080-2095 to-addresses=172.31.208.2 comment="RouterOS2Ray TCP listeners"
/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface=bridge src-address=192.168.88.0/24 dst-address=192.168.88.1 protocol=udp dst-port=2080-2095 to-addresses=172.31.208.2 comment="RouterOS2Ray UDP listeners"
/container/mounts/add list=ROUTEROS2RAY src=disk1/routeros2ray-config dst=/config mode=rw
/container/add name=routeros2ray file=disk1/routeros2ray.tar interface=veth-routeros2ray root-dir=disk1/routeros2ray-root mountlists=ROUTEROS2RAY memory-max=268435456 start-on-boot=no logging=yes
