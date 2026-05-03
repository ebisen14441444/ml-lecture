import glob
import os
from pathlib import Path

import requests


class ThemeSetup:
    @staticmethod
    def download_css(url, output_path):
        response = requests.get(url)
        with open(output_path, "w") as file:
            file.write(response.text)

class CommandBuilder:
    @staticmethod
    def build_marp_command(slide, css_file="assets/marp-style.css"):
        basename = os.path.splitext(slide)[0]
        return f"marp {slide} --pdf --html --allow-local-files --theme-set {css_file} --output {basename}.pdf"

    @staticmethod
    def build_almo_command(page, config_file="assets/config.yaml"):
        basename = os.path.splitext(page)[0]
        return f"almo-cli build {page} -o {basename}.html --config {config_file}"

class MarkdownProcessor:
    @staticmethod
    def remove_frontmatter(content):
        lines = content.split("---")
        return "---" + "---".join(lines[2:])

    @staticmethod
    def replace_img_path(ch_prefix, content):
        return content.replace("img/", f"img/{ch_prefix}_")

    @staticmethod
    def merge_slides(slides, output_file):
        with open(output_file, "w") as output:
            with open(slides[0]) as first_slide:
                ch_prefix = Path(slides[0]).parent.name
                output.write(MarkdownProcessor.replace_img_path(ch_prefix, first_slide.read()))
            for slide in slides[1:]:
                ch_prefix = Path(slide).parent.name
                with open(slide) as slide_file:
                    output.write("\n\n<!-- PAGE BREAK -->\n\n")
                    output.write(f"\n\n<!-- SLIDE: {slide} -->\n\n")
                    content = slide_file.read()
                    content = MarkdownProcessor.remove_frontmatter(content)
                    content = MarkdownProcessor.replace_img_path(ch_prefix, content)
                    output.write(content)

    @staticmethod
    def copy_images_with_prefix(imgs, output_dir):
        os.makedirs(output_dir, exist_ok=True)
        for img in imgs:
            ch_prefix = Path(img).parents[1].name
            cmd = f'cp {img} {output_dir}/{ch_prefix}_{Path(img).name}'
            os.system(cmd)

def main():
    year = os.environ.get("LECTURE_YEAR", "2024")
    year_dir = f"years/{year}"
    css_url = "https://raw.githubusercontent.com/abap34/honwaka-theme/main/style.css"
    ThemeSetup.download_css(css_url, "assets/marp-style.css")

    data = {
        "pages": [
            f"{year_dir}/supplement/colab.md",
            f"{year_dir}/supplement/preface.md",
            f"{year_dir}/supplement/pandas.md",
        ],
        "slides": sorted(list(glob.glob(f"{year_dir}/ch*/lecture.md", recursive=True))),
        "additional_slides": [
            f"{year_dir}/supplement/competetion.md"
        ]
    }

    print("--- pages ---")
    for page in data["pages"]:
        print(page)
        cmd = CommandBuilder.build_almo_command(page)
        os.system(cmd)

    print("--- slides ---")
    for slide in data["slides"]:
        print(slide)
        cmd = CommandBuilder.build_marp_command(slide)
        os.system(cmd)
    
    print("--- imgs ---")
    imgs = glob.glob(f"{year_dir}/ch*/img/*", recursive=True)

    MarkdownProcessor.copy_images_with_prefix(imgs, output_dir=f"{year_dir}/img")

    merged_slides = f"{year_dir}/slides.md"
    MarkdownProcessor.merge_slides(data["slides"], output_file=merged_slides)

    print("--- additional slides ---")
    print(merged_slides)
    cmd = CommandBuilder.build_marp_command(merged_slides)
    os.system(cmd)

    for additional_slide in data["additional_slides"]:
        print(additional_slide)
        cmd = CommandBuilder.build_marp_command(additional_slide)
        os.system(cmd)

if __name__ == "__main__":
    main()
