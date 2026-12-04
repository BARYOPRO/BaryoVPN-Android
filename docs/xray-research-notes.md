# Xray compatibility research notes

Sources consulted:

1. https://xtls.github.io/en/config/transport.html — Xray Transport Configuration. The official documentation separates transport method, transport security, and additional settings. Valid methods include RAW, XHTTP, mKCP, gRPC, WebSocket, HTTPUpgrade, and Hysteria. Security values are none, TLS, and REALITY. REALITY is valid only with RAW/TCP, XHTTP, or gRPC; TLS supports RAW/TCP, XHTTP, mKCP, gRPC, WebSocket, HTTPUpgrade, and Hysteria. The compatibility tables distinguish protocol, transport, and security layers.


3. https://xtls.github.io/en/config/routing.html — Xray Routing. Routing rules are evaluated top-to-bottom and may target outboundTag or balancerTag. The routing object supports domainStrategy, rules, and balancers. Balancing must be represented by valid Xray balancer objects rather than a UI-only speed label.

