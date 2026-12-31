# Rack network isolation — 23 December 2026

**Scope:** a bounded operational check of GL.iNet WAN exposure and Proxmox VM
102's access to the private network. This is not an external port sweep, a
campaign security pass, or evidence that a guest was compromised.

## Observed and fixed

| Boundary | Before | Change and evidence |
|---|---|---|
| VM 102 → management LAN | Proxmox firewall disabled. The Debian guest and production API container each opened new TCP connections to the router HTTPS, Proxmox HTTPS, and iDRAC HTTPS listeners. | Enabled the Proxmox cluster gate without enabling the host firewall or changing other guests. Enabled the VM and its single NIC, pinned its source address/MAC, and dropped new private IPv4, local IPv6, and multicast traffic. Retest: all six TCP connections were denied. IPv4 and IPv6 drop rules were present in the running hypervisor ruleset. |
| VM 102 → required services | VM DHCP and DNS are provided by the router. Public HTTPS is used by the workload. | Explicitly kept router DNS and DHCP, connection replies, and public egress. DNS passed from the guest and API container, public HTTPS egress returned 200, and the admin SSH session still connected. |
| WAN → router and old Ubuntu | Router WAN HTTPS/SSH and DMZ off; public SSH forward disabled. Three legacy TURN forwards were enabled but neither the old Ubuntu host nor its running dev stack had a TURN listener configured. | Disabled the existing 3478, 35000–35200 and 5349 rules without deleting them. Did not change VPN configuration. |
| WAN → web10 production | Ports 80 and 443 forwarded TCP and UDP to Debian, whose web listener uses TCP. | Narrowed both to TCP, keeping the same destination. All seven public production HTTPS checks returned 200. Production and dev API readiness also passed directly from the rack. |

## VM 103 follow-up

At the TorahAnytime guest → management LAN boundary, VM 103 now uses the
same ordered outbound rules and firewall options as VM 102. Its NIC has
firewall enforcement and MAC filtering. Unlike VM 102, it still uses a
temporary DHCP lease; no source-IP allowlist was pinned. Pin it after the
stable reservation is confirmed, and retest new management connections.

The router web UI answered from the guest before the change. After application,
an initial ordering error also blocked router TCP DNS; moving the DNS and DHCP
exceptions before the private-network drops restored the intended policy.
The guest and its API container then both timed out on fresh router HTTP/HTTPS
and Proxmox SSH/HTTPS connections. Both retained router TCP DNS, public DNS and
verified public HTTPS. The running IPv4 and local IPv6 drop rules were checked;
neither iDRAC nor a live IPv6 management destination was separately probed
from VM 103. Demo internal smoke and public web10 readiness passed. No router,
host-wide policy, or other VM changed in this follow-up.

## VM 104 (research node), 30 December 2026

Created with the VM 103 outbound rules, NIC firewall and MAC filtering active
before first boot. From the guest and a disposable container, fresh connections
to the router, Proxmox (IPv4 and link-local IPv6), iDRAC, VM 102 and VM 103 all
failed; router TCP DNS, name lookup and public HTTPS passed. The IPv4 and IPv6
drop rules were present in the running ruleset. It uses a DHCP lease, so no
source address is pinned yet.

## Remaining limits

- The guest's default public egress policy is **ACCEPT**. A public destination
  allowlist requires inventory and functional testing of DNS, updates, federation,
  media, telemetry and other enabled integrations before tightening it.
- DNS and DHCP still reach the router; this is not a total router disconnect.
  Enforcement is outside the guest, but is not a separate VLAN or proof against a
  compromised hypervisor. Processes on the same VM are not isolated by this rule.
- Router UI inspection and save confirmations are not a remote IPv4/IPv6 port
  inventory. UPnP state and upstream/NAT reachability were not independently
  verified. No Ubuntu firewall policy was changed.
- Recheck the address allowlist if the reservation or NIC changes. Rerun the
  management-socket denial and public/administrator smoke checks after rack or
  firewall changes.
- Future VMs do not inherit these per-VM/NIC settings. A security group and
  template reduce omission but are not automatic enforcement. The stronger
  default is a workload bridge/VLAN without management interfaces, a default
  deny from workload to management at the gateway (IPv4 and IPv6), and a
  provisioning check that rejects normal guests on management networks. This
  topology is a recommendation, not implemented here.
