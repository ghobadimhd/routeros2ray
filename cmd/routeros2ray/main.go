package main

import (
	"flag"
	"log"
	"os"
	"routeros2ray/internal/service"
	"routeros2ray/internal/webui"
)

func main() {
	offline := flag.Bool("offline", false, "write the standalone HTML editor to stdout")
	flag.Parse()
	if *offline {
		if _, err := os.Stdout.Write(webui.Page()); err != nil {
			log.Fatal(err)
		}
		return
	}
	service.Serve()
}
