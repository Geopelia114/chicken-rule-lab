# Chicken Rule Lab

Watch a blocky chicken build a highway by following two rules. On grass it turns right and lays wool. On wool it turns left and clears the cell. Change the rules or add another chicken to see what happens. The lab also includes voxel worlds with flying bees.

## Play offline

Download **chicken-rule-lab-v1.0.zip**, extract it, and open **chicken-rule-lab.html** in Chrome or Edge. The interface is in Simplified Chinese. [Download v1.0](https://github.com/Geopelia114/chicken-rule-lab/releases/download/v1.0/chicken-rule-lab-v1.0.zip)

- Choose **单鸡长路** to watch the first highway form. Use **单步** to advance one step or **退一步** to go back.
- Open **画图与改规则** to paint the starting board, edit turn and movement rules, place agents, and exchange experiments as JSON.
- Try **十二色三角** and choose **3,000 亿步** under **远期全景** to see the triangle after 300 billion steps. You can zoom in, follow the chicken, and keep stepping. Custom rules calculate from their own starting board.

The browser saves progress on this device. The optional **对照原片** panel opens a video and TTML or WebVTT captions you select locally. Select the files again after reopening the page.

## Run from source

Open **index.html** in the repository root. The HTML, CSS, and classic JavaScript files run directly from disk. Scene definitions live in **src/scenes.js**. The simulation engine is in **src/simulation.js**.

To reproduce the single-file release ZIP with Python 3, run this command from the repository root.

~~~sh
python tools/package_release.py v1.0
~~~

The numbered experiments follow Catica's video. [Watch the original on YouTube](https://www.youtube.com/watch?v=BAvGtkcJI24)
