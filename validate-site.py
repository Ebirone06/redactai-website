"""Parse and validate the actual generated deployment files with the standard library."""

from base64 import b64encode
from collections import Counter
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.parse import urljoin, urlsplit


ROUTES = ("index.html", "capabilities/index.html", "download/index.html")
LOCAL_ASSETS = {
    "assets/site.js", "assets/site.css", "assets/favicon.svg", "assets/social.png",
    "assets/fonts/Geist.woff2", "assets/fonts/GeistMono.woff2", "assets/fonts/OFL-Geist.txt",
}
PORTFOLIO = "https://ebironemichael.vercel.app/"
DEVELOPER = "https://github.com/Ebirone06"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def external_url(value):
    parsed = urlsplit(value)
    require(parsed.scheme == "https" and parsed.hostname and not any(
        (parsed.username, parsed.password, parsed.port, parsed.query, parsed.fragment)
    ), "External URL must use canonical HTTPS without credentials, port, query or fragment.")
    return parsed


class Page(HTMLParser):
    def __init__(self, root, route, release, site):
        super().__init__(convert_charrefs=True)
        self.root = root
        self.route = route
        self.release = release
        self.site = site
        self.anchors = Counter()
        self.assets = Counter()
        self.external = Counter()
        self.metadata = []
        self.script = None
        self.csp = None
        self.referrer = None

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        require(len(data) == len(attrs), "Duplicate markup attributes.")
        require(not any(k == "style" or k.startswith("on") for k in data), "Inline style or event handler.")
        require(tag not in {"base", "form", "iframe", "object", "embed", "style", "video", "audio"},
                "Unsupported active content.")
        require(not (tag == "input" and data.get("type") != "search"), "Only local profile search is allowed.")
        if tag == "meta":
            equiv = data.get("http-equiv", "").lower()
            require(equiv in ("", "content-security-policy"), "Unexpected HTTP-equivalent metadata.")
            if equiv:
                require(self.csp is None and not self.assets and not self.anchors and not self.metadata,
                        "Missing early or duplicate Content Security Policy.")
                self.csp = data["content"]
            if data.get("name") == "referrer":
                require(self.referrer is None, "Duplicate referrer policy.")
                self.referrer = data["content"]
            if data.get("property") == "og:image":
                require(data["content"] == self.site + "/assets/social.png", "Unexpected social asset.")
        if tag == "script":
            require(self.csp, "Script preceding Content Security Policy.")
            if "src" in data:
                require("defer" in data, "Application script must defer.")
                self.asset(data["src"], "assets/site.js")
                self.script = "external"
            else:
                require(data == {"type": "application/ld+json"}, "Unexpected inline script.")
                self.script = "metadata"
                self.metadata.append("")
        if tag == "link":
            relation = data.get("rel")
            if relation == "canonical":
                expected = self.site + "/" + self.route.removesuffix("index.html")
                require(data["href"] == expected, "Unexpected canonical page.")
            else:
                expected = {"icon": "assets/favicon.svg", "stylesheet": "assets/site.css"}
                require(relation in expected, "Unexpected linked resource.")
                self.asset(data["href"], expected[relation])
        if tag == "a":
            url = data["href"]
            parsed = urlsplit(url)
            if parsed.scheme or parsed.netloc:
                external_url(url)
                self.external[url] += 1
                if url in (PORTFOLIO, DEVELOPER):
                    require(data.get("target") == "_blank" and data.get("rel") == "noopener noreferrer",
                            "Attribution policy changed.")
            else:
                require(not parsed.query and not any(c in url for c in "\\%"), "Unsafe local navigation.")
                if parsed.path:
                    target = urljoin("/" + self.route, url)
                    require(target in {"/", "/capabilities/", "/download/"}, "Unexpected local route.")
                self.anchors[url] += 1
        if tag not in {"a", "link", "script"}:
            require(not {"src", "srcset", "href", "action", "formaction", "poster"} & data.keys(),
                    "Unexpected resource or navigation attribute.")

    def handle_endtag(self, tag):
        if tag == "script":
            self.script = None

    def handle_data(self, value):
        if self.script == "metadata":
            self.metadata[-1] += value
        elif self.script == "external":
            require(not value.strip(), "Unexpected inline script body.")

    def asset(self, url, expected):
        require(self.csp and urljoin("/" + self.route, url) == "/" + expected and
                url in {"./" + expected, "../" + expected}, "Unexpected asset URL.")
        self.assets[expected] += 1

    def validate(self):
        require(self.referrer == "no-referrer" and len(self.metadata) == 1, "Missing browser protections.")
        metadata = self.metadata[0]
        mark = b64encode(sha256(metadata.encode()).digest()).decode()
        expected_csp = ("default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; "
                        f"script-src 'self' 'sha256-{mark}'; style-src 'self'; img-src 'self'; font-src 'self'; "
                        "connect-src 'none'; frame-src 'none'; worker-src 'none'")
        require(self.csp == expected_csp, "Unexpected Content Security Policy.")
        linked = json.loads(metadata)
        require(linked.get("downloadUrl") == self.release["archive"]["url"], "Unapproved structured-data download.")
        require(self.assets == Counter({"assets/site.js": 1, "assets/site.css": 1, "assets/favicon.svg": 1}),
                "Missing or duplicate referenced assets.")
        repo = self.release["repositoryURL"]
        download = self.route == ROUTES[2]
        expected = Counter({
            self.release["archive"]["url"]: 2 if self.route == ROUTES[1] else 3,
            repo: 2, repo + "/blob/main/README.md": 2 if download else 1,
            repo + "/blob/main/LICENSE": 2 if download else 1, PORTFOLIO: 1, DEVELOPER: 1,
        })
        if download:
            expected.update([self.release["checksum"]["url"], self.release["releaseURL"],
                             self.release["releasesURL"], repo + "/issues", repo + "/blob/main/CONTRIBUTING.md"])
        require(self.external == expected, f"Unapproved, missing or conflicting external link on {self.route}.")
        prefix = "./" if self.route == ROUTES[0] else "../"
        anchors = Counter({prefix: 4, prefix + "capabilities/": 3 if self.route == ROUTES[0] else 2,
                           prefix + "download/": 2, "#main": 1})
        if self.route == ROUTES[0]:
            anchors["#privacy"] = 1
        require(self.anchors == anchors, f"Missing or conflicting local navigation on {self.route}.")


def validate(root, release, site):
    files = set()
    for path in root.rglob("*"):
        require(not path.is_symlink(), "Deployment contains a symbolic link.")
        if path.is_file():
            files.add(path.relative_to(root).as_posix())
    require(files == (set(ROUTES) | LOCAL_ASSETS | {".nojekyll", "robots.txt", "sitemap.xml"}),
            "Incomplete or unexpected deployment files.")
    css = (root / "assets/site.css").read_text(encoding="utf-8")
    require(not re.search(r"@import\b", css, re.I) and set(re.findall(r'url\(["\']?([^)"\']+)', css, re.I))
            == {"fonts/Geist.woff2", "fonts/GeistMono.woff2"}, "Unexpected stylesheet resources.")
    result = {}
    for route in ROUTES:
        parser = Page(root, route, release, site)
        parser.feed((root / route).read_text(encoding="utf-8"))
        parser.close()
        parser.validate()
        result[route] = {"external_links": parser.external, "local_links": parser.anchors,
                         "structured_download": release["archive"]["url"]}
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(validate(Path(sys.argv[1]), json.loads(sys.argv[2]), sys.argv[3]), sort_keys=True))
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Website validation failed: {error}")
