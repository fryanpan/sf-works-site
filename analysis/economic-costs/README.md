# economic-costs

The figures in the white paper's [Costs section](https://sf-works.org/transportation/safer-streets-whitepaper/part-1/costs/) and its [detail page](https://sf-works.org/transportation/safer-streets-whitepaper/part-1/economic-costs/): what crashes and driving cost San Francisco a year, and what more walking and biking would save.

    python3 analysis/economic-costs/economic_costs.py            # every figure
    python3 analysis/economic-costs/economic_costs.py --sources  # every input, with a link to its source

- [`inputs.json`](inputs.json) holds every input, with its source and the day it was read. An input we assumed says so. The thirteen that set the health range carry a low and a high.
- [`economic_costs.py`](economic_costs.py) explains the method at its top, and how it draws the range around the deaths avoided.
- [`tests/test_economic_costs.py`](tests/test_economic_costs.py) runs on every pull request and fails if a figure the script works out changes. It doesn't read the pages; [`economic-costs-figures-test.mjs`](../../site/tests/economic-costs-figures-test.mjs) does, and fails if one prints a different figure.
