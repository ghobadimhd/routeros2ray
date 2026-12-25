# Set the reserved administration computer's IPv4 address before importing.
:local adminIP "192.168.88.102"
:if ([:len [/file find where name="disk1/lte-studio-v2.tar"]] != 1) do={ :error "Missing disk1/lte-studio-v2.tar" }
:if ([:len [/file find where name="disk1/dlx-config"]] != 1) do={ :error "Create disk1/dlx-config first" }
:if ([:len [/file find where name="disk1/studio2-root"]] != 0) do={ :error "Choose a fresh extraction directory" }
:if ([:len [/container find where name="lte-studio-v2"]] != 0) do={ :error "Already installed" }
:if ([:len [/container/mounts find where list="STUDIO2"]] != 0) do={ :error "Mount already exists" }
:if ([:len [/ip/firewall/filter find where comment~"^Studio2 "]] != 0) do={ :error "Studio2 firewall rules already exist" }
:if ([:len [/ip/firewall/nat find where comment~"^Studio2 "]] != 0) do={ :error "Studio2 NAT rules already exist" }
:if ([:len [/interface/veth find where name="veth-dlx"]] != 1) do={ :error "Install the DLX network first" }
:if ([:len [/ip/firewall/filter find where comment="DLX drop other container forwarding"]] != 1) do={ :error "Missing DLX filter anchor" }
:if ([:len [/ip/firewall/filter find where comment="DLX established before FastTrack"]] != 1) do={ :error "Missing DLX connection tracking rule" }
:if ([:len [/ip/firewall/filter find where chain=input and action=jump and jump-target=home-input]] != 1) do={ :error "Missing home-input rule" }
/ip/firewall/filter/add chain=input action=drop in-interface=br-dlx place-before=[find where chain=input and action=jump and jump-target=home-input] comment="Studio2 block router access"
/ip/firewall/filter/add chain=dlx-forward action=accept in-interface=bridge out-interface=br-dlx src-address=$adminIP dst-address=172.31.208.2 protocol=tcp dst-port=8090 connection-state=new,established place-before=[find where comment="DLX established before FastTrack"] comment="Studio2 UI admin"
/ip/firewall/filter/add chain=dlx-forward action=drop in-interface=bridge out-interface=br-dlx dst-address=172.31.208.2 protocol=tcp dst-port=8090 place-before=[find where comment="DLX established before FastTrack"] comment="Studio2 UI deny"
/ip/firewall/filter/add chain=dlx-forward action=accept in-interface=bridge out-interface=br-dlx src-address=192.168.88.0/24 dst-address=172.31.208.2 protocol=tcp dst-port=2080-2095 connection-nat-state=dstnat place-before=[find where comment="DLX drop other container forwarding"] comment="Studio2 TCP listeners"
/ip/firewall/filter/add chain=dlx-forward action=accept in-interface=bridge out-interface=br-dlx src-address=192.168.88.0/24 dst-address=172.31.208.2 protocol=udp dst-port=2080-2095 connection-nat-state=dstnat place-before=[find where comment="DLX drop other container forwarding"] comment="Studio2 UDP listeners"
/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface=bridge src-address=192.168.88.0/24 dst-address=192.168.88.1 protocol=tcp dst-port=2080-2095 to-addresses=172.31.208.2 comment="Studio2 TCP listeners"
/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface=bridge src-address=192.168.88.0/24 dst-address=192.168.88.1 protocol=udp dst-port=2080-2095 to-addresses=172.31.208.2 comment="Studio2 UDP listeners"
/container/mounts/add list=STUDIO2 src=disk1/dlx-config dst=/config mode=rw
/container/add name=lte-studio-v2 file=disk1/lte-studio-v2.tar interface=veth-dlx root-dir=disk1/studio2-root layer-dir=disk1/studio2-layers mountlists=STUDIO2 memory-max=268435456 start-on-boot=no logging=yes
