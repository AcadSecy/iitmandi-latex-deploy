// A .bib file as people write them: 20 entries in mixed styles, with @string,
// @preamble and @comment blocks, comments, one exact duplicate (koenig:2019)
// and one key used by two different entries (smith2020).
export const REALISTIC_BIB = String.raw`% Encoding: UTF-8
% References for the thesis, collected from several sources

@preamble{ "\providecommand{\noopsort}[1]{}" }

@String{ieeetpami = "IEEE Transactions on Pattern Analysis and Machine Intelligence"}
@STRING(acm = {Association for Computing Machinery})

@Article{smith2020,
    Author = {Smith, John and M{\"u}ller, J{\"o}rg},
    Title = "Deep Learning for {BibTeX} Files",
    Journal = ieeetpami,
    Year = 2020, Month = jan,
    Volume = {42}, Number = "3",
    Pages = {1--10}
}

@inproceedings{zhang-li_2019:cvpr,
  title={A {Very} {Nested {Title {With} Braces}}},
  author={Zhang, Wei and Li, Na},
  booktitle={Proceedings of the {IEEE} Conference on Computer Vision and Pattern Recognition ({CVPR})},
  year={2019},
  pages={100--108}
}

@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The {\TeX}book},
  publisher = {Addison-Wesley},
  address   = {Reading, Massachusetts},
  year      = 1984
}

% Our own papers
@misc{doi:10.1000/xyz_123-a,
  author = {Kumar, Priya},
  title = {Keys with colons, slashes, dashes and underscores},
  howpublished = {\url{https://example.org/a_b-c/d?e=f%20g}},
  year = 2021,
  note = {Accessed } # mar # { 2021}
}

@ARTICLE{Abadi2016,
  author = "Abadi, Mart{\'\i}n and others",
  title = "{TensorFlow}: A System for Large-Scale Machine Learning",
  journal = acm # " Queue",
  year = "2016"
}

@article(koenig:2019,
  author = {K{\"o}nig, Anna and Øster, Bjørn},
  title = {Résumé of naïve façades — ein Überblick},
  journal = {Zeitschrift für Beispiele},
  year = 2019,
  month = dec
)

@inproceedings{lee2018,
  author = {Lee, Min-jun and 李, 小龙},
  title = {多言語 {BibTeX} の処理},
  booktitle = {Proc. of the Example Workshop},
  year = 2018,
  % pages = {1--4},
  doi = {10.1000/example.2018}, % checked
}

@phdthesis{Banerjee2017,
  author = {Banerjee, Ananya},
  title = {On the Tidiness of Bibliographies},
  school = {Indian Institute of Technology Mandi},
  year = 2017
}

@techreport{rfc2119,
  author = {Bradner, S.},
  title = {Key words for use in {RFCs} to Indicate Requirement Levels},
  institution = {IETF},
  type = {RFC},
  number = 2119,
  year = 1997,
  month = mar
}

@article{koenig:2019,
  author = {K{\"o}nig, Anna and Øster, Bjørn},
  title = {Résumé of naïve façades — ein Überblick},
  journal = {Zeitschrift für Beispiele},
  year = 2019,
  month = dec
}

@incollection{wu2015,
  author = {Wu, Hao},
  title = {Quoted "words" inside braces},
  booktitle = "Collected {"}Essays{"}",
  editor = {Chen, Li},
  publisher = {Springer},
  year = 2015,
  pages = {33--47}
}

@manual{cran:ggplot2,
  title = {ggplot2: Elegant Graphics for Data Analysis},
  author = {Wickham, Hadley},
  organization = {R Foundation},
  year = {2016},
  url = {https://ggplot2.tidyverse.org}
}

@comment{jabref-meta: databaseType:bibtex;}

@article{smith2020,
  author = {Smith, Jane},
  title = {A Different Paper with the Same Key},
  journal = {Journal of Examples},
  year = 2020
}

@unpublished{Turing1950draft,
  author = {Turing, Alan M.},
  title = {Computing Machinery and Intelligence (draft)},
  note = {Unpublished manuscript},
  year = 1950
}

@online{github/overleaf,
  author = {{Overleaf contributors}},
  title = {Overleaf},
  url = {https://github.com/overleaf/overleaf},
  urldate = {2024-01-15},
  year = 2024
}

@mastersthesis{patel_2022,
  author = {Patel, Ravi},
  title = {Sorting Citation Keys},
  school = {IIT Mandi},
  year = 2022,
  month = jul
}

@inbook{Brown:2010:ch3,
  author = {Brown, Carol},
  title = {Chapter Three},
  chapter = 3,
  publisher = {Example Press},
  year = 2010
}

@proceedings{icml2023,
  title = {Proceedings of the 40th International Conference on Machine Learning},
  editor = {Krause, Andreas and Brunskill, Emma},
  publisher = {PMLR},
  year = 2023,
  volume = 202
}

@misc{Zeta2000,
  title = {Last in Order},
  howpublished = "Leaflet",
  year = 2000
}

@article{alpha-beta,
  author = {Alpha, A. and Beta, B.},
  title = {The {Alpha--Beta} Method},
  journal = {Journal of Search},
  year = 1975,
  volume = 6,
  pages = {293--326}
}
`
