import { MockExamSet } from '../../../data/mockExams';

const SECTION_1_SCRIPT = `International English Language Testing System. Listening Practice Simulation.
Section 1. You will hear an enquiry dialogue between a community events coordinator and a resident booking a venue for a charity art exhibition and workshop series.
First, you have some time to look at questions 1 to 5.
Now listen carefully and answer questions 1 to 5.

Coordinator: "Good morning, Oakridge Community Centre and Events Bureau. My name is Eleanor Vance. How can I assist you today?"
Julian: "Good morning, Mrs. Vance. My name is Julian Thornton. I am calling on behalf of the Oakridge Fine Arts Guild to enquire about hiring one of your main function suites for a weekend charity art exhibition and community workshop series in the autumn."
Coordinator: "Splendid! We host a wide range of cultural exhibitions, craft fairs, and regional society gatherings throughout the year, and we are always pleased to welcome the Fine Arts Guild. Let me open an event reservation application on our municipal booking portal. May I take your full surname first, please?"
Julian: "Yes, certainly. My surname is Thornton. Let me spell that out for you clearly: T-H-O-R-N-T-O-N."
Coordinator: "Thank you, Mr. Thornton. That is T-H-O-R-N-T-O-N. I have entered your name as the primary event licence holder. And what is the most reliable telephone number where our bookings and facilities team can reach you regarding contract confirmation, public liability documentation, and emergency updates?"
Julian: "You can reach me at my home landline on 01632 960882... Oh, wait a moment! Please accept my apologies, Mrs. Vance! We are having our home landline and broadband wiring completely replaced all this fortnight, so that landline is currently disconnected. You had better record my personal mobile number instead. It is 07892 411503."
Coordinator: "Right, let me cross out the landline and update that in our system: active mobile 07892 411503. Perfect. And what is the planned date for the exhibition weekend?"
Julian: "After checking with our participating painters and ceramicists, we have selected Saturday, the 14th of October."
Coordinator: "Saturday, 14th October is completely free in our autumn calendar, so I have provisionally locked that date in for you. And regarding the primary purpose of the gathering, you mentioned a charity art exhibition?"
Julian: "Yes, exactly. Thirty local artists will showcase original oil paintings, studio pottery, and bronze sculpture, with all admission ticket sales and silent auction proceeds benefiting the regional children's hospice foundation."
Coordinator: "That is a wonderful local cause, Mr. Thornton. The municipal council is always delighted to support charitable arts initiatives. Now, will your exhibition committee require early access on Friday evening for setting up modular display boards, plinths, and directional lighting tracks?"
Julian: "Yes, indeed! Having access on Friday evening from 18:00 to 21:00 would be enormously helpful for our volunteer staging crew so we are not rushing on Saturday morning."
Coordinator: "Splendid. I have added complimentary Friday evening staging access to your reservation notes."

Now look at questions 6 to 10.
Listen carefully and answer questions 6 to 10.

Coordinator: "Now, regarding our suite options: for an exhibition featuring framed artwork, sculpture plinths, and interactive afternoon workshops, we strongly recommend our largest room, the Riverside Suite on the ground floor. It features movable acoustic display panels, high vaulted ceilings, and abundant natural northern light that eliminates glare on canvas paintings."
Julian: "The Riverside Suite sounds absolutely ideal for our layout."
Coordinator: "And how many visitors and guests are you anticipating in the hall at any given time?"
Julian: "Based on last year's attendance figures, we estimate approximately 85 attending guests during peak afternoon hours."
Coordinator: "Splendid. An 85-guest attendance fits comfortably within the Riverside Suite's fire-safety capacity threshold of one hundred and twenty people. Will your speakers require any specialized audiovisual equipment, such as an overhead digital projector for the afternoon artist talks?"
Julian: "Yes, please! An overhead digital projector with a high-definition screen and a portable wireless lapel microphone would be wonderful for our scheduled afternoon panel discussions on watercolour restoration."
Coordinator: "Noted: digital projector and wireless microphone setup included in the room inventory at no extra charge. And will your volunteer caterers require access to our commercial kitchen, or just the small tea and coffee refreshment counter in the main foyer?"
Julian: "We will definitely need full access to the commercial kitchen, as our hospitality volunteers plan to prepare light buffet lunches, savoury pastries, and hot beverages throughout the exhibition."
Coordinator: "Full commercial kitchen access, including the industrial dishwasher and chilled larder, is now added to your booking. Now, regarding administrative fees: room hire for the full Saturday session is £280, and there is a mandatory refundable security deposit of £150, which is returned electronically within three working days after our duty caretaker completes the post-event floor and equipment inspection."
Julian: "A £150 refundable security deposit is completely reasonable. And what time can our setup team collect the security keys on Saturday morning to begin arranging the final catalogue brochures and welcome tables?"
Coordinator: "Key collection is available from our duty caretaker at 08:30 AM sharp at the main security office by the north barrier."
Julian: "08:30 AM sharp. Excellent! And is there designated off-street parking on site for our Luton unloading van?"
Coordinator: "Yes, we reserve two level loading bays directly adjacent to the rear kitchen entrance specifically for event organizers and heavy art crates."
Julian: "Wonderful! Thank you so much for all your thorough assistance, Mrs. Vance!"
Coordinator: "You are most welcome, Mr. Thornton. I will email your provisional booking invoice this afternoon. Have a wonderful day! Goodbye."

That is the end of Section 1. You now have half a minute to check your answers.`;

const SECTION_2_SCRIPT = `Section 2. You will hear an orientation talk given by Clara Hughes, Senior Park Ranger, to a group of visitors and new volunteer guides at the grand reopening of the Riverside Heritage Park and Botanical Reserve.
First, you have some time to look at questions 11 to 15.
Now listen carefully and answer questions 11 to 15.

Ranger Clara: "Good morning, everyone, and a very warm welcome to the Riverside Heritage Park and Botanical Reserve! My name is Clara Hughes, and I am the Senior Park Ranger overseeing our ecological restoration and public outreach program. Following an extensive eighteen-month conservation initiative funded jointly by the National Heritage Lottery Fund and municipal environmental grants, we are absolutely thrilled to welcome members of the public and our new volunteer trail wardens back to our seventy-hectare parkland reserve.

Before we embark on our guided walking tour along the restored riverbank, I would like to orient you using the illustrated park map displayed on your information screens and printed on page three of your welcome brochures. If you look at the bottom left corner of the layout, you will see our historic wrought-iron main public entrance, marked as West Arch. Immediately after passing through West Arch, if you take the wide cobblestone path leading north toward the cedar lawn, you will see Building A directly on your left—that is our Visitor Information Center, where guests can pick up seasonal trail guides, purchase topographical maps, and reserve high-power optical binoculars for bird watching along the river estuary.

Moving eastward along the central gravel avenue past the Victorian stone fountain, directly adjacent to the ornamental water basin at Point B, stands the newly renovated Riverside Cafe Terrace, offering organic refreshments, herbal infusions, and homemade light lunches prepared from ingredients grown on local regional farms.

Now, for families visiting with young children, if you turn right at the central stone fountain and follow the raised timber boardwalk leading behind the historic Heritage Apple Orchard, tucked safely away from the deep fast-flowing water of the main riverbank, you will find Building C—our Children's Discovery Play Area, featuring interactive timber climbing structures, hand-pumped water-play channels, and bio-inspired sensory gardens planted with fragrant lavender and chamomile.

If you continue along the main river path heading northeast toward the quiet reed wetlands, situated right beside the North Marsh Pond at Point D, you will discover the Wildlife Observation Hide. This sustainably built larch-wood structure features sound-dampened viewing slots, bench seating, and camouflage reed screening designed specifically for observing wintering waterfowl, nesting mute swans, and rare Eurasian kingfishers without disturbing their delicate natural foraging habitat.

Finally, along the far eastern perimeter fence at Point F, adjoining the ancient woodland trail and irrigation stream, lies our Native Tree Nursery, where our botanical propagation team cultivates indigenous pedunculate oak, black alder, hazel, and rowan saplings for regional reforestation and riverbank stabilization projects across the county."

Now look at questions 16 to 20.
Listen carefully and answer questions 16 to 20.

Ranger Clara: "Now, I would like to outline a few practical operational details regarding park access, seasonal ticketing, vehicle parking, and our community volunteer conservation stewardship programs.

General admission to the main park grounds, riverside meadows, and woodland walking trails remains completely free of charge for all members of the public throughout the entire year. However, for entry to our climate-controlled tropical glasshouses and guided high-level canopy walkway tours, standard adult day passes cost £8. I am delighted to announce that local senior citizens and full-time university students qualify for our discounted concession rate of £5 upon presenting valid photographic identification or student union cards at the ticket desk.

Regarding seasonal park opening hours: during the bright spring and summer months from April to September, the perimeter gates remain open until 20:00 in the evening. However, during the autumn and winter season, starting from the first of October, the main park gates close strictly at 18:00 (6:00 PM) to protect nocturnal foraging wildlife such as badgers and bats, and to ensure visitor safety along unlit riverbank paths.

For visitors arriving by private motor vehicle: while our primary West Arch paved car park comfortably accommodates weekday visitor traffic and school coaches, weekend and bank holiday visitors are strictly required to park in the South Overflow Car Park, located just two hundred meters south of the main entrance along Meadow Lane, connected by a step-free pedestrian footpath.

Finally, for those of you interested in joining our hands-on volunteer stewardship program: we run two regular practical working sessions every month. Our Tree Planting and Woodland Care team meets on Saturdays only from 09:30 to 12:30. Volunteers assist our rangers with sapling mulching, deer-guard installation, and invasive rhododendron clearance. Conversely, our Stream Water Quality Monitoring team, which conducts dissolved-oxygen testing, pH sampling, and aquatic macro-invertebrate counts along the tributary brooks, operates on the first Sunday of each month. Full field training, testing kits, and waterproof waders are provided for all registered volunteers.

Should you wish to sign up for either stewardship team, please speak with my colleague Tom at the Visitor Information Center desk at the conclusion of our walk. Thank you very much for your attention today, and I hope you thoroughly enjoy your visit to Riverside Heritage Park!"

That is the end of Section 2. You now have half a minute to check your answers.`;

const SECTION_3_SCRIPT = `Section 3. You will hear a university tutorial discussion between a senior lecturer in renewable energy engineering, Dr. Arthur Pendelton, and two postgraduate energy systems students, Hannah and Marcus, reviewing their collaborative research project on urban micro-grids.
First, you have some time to look at questions 21 to 25.
Now listen carefully and answer questions 21 to 25.

Dr. Pendelton: "Good afternoon, Hannah, Marcus. Please come in and take a seat. Today we need to review your progress on the collaborative research paper regarding sustainable urban micro-grids before your presentation at the upcoming faculty symposium. To begin, Hannah, how would you summarize the core thermodynamic and economic advantage of decentralized micro-grids compared to conventional national power grids?"

Hannah: "Well, Dr. Pendelton, the most compelling finding in our literature review is the dramatic reduction in transmission and distribution losses. In traditional centralized grids, electricity generated at distant coal, gas, or nuclear power stations travels over hundreds of kilometers of high-voltage transmission lines, losing up to eight percent of total generated power as dissipated heat before reaching end consumers. Micro-grids generate electricity locally using rooftop solar arrays, small wind turbines, or ground-source heat pumps right where the energy is consumed, virtually eliminating long-distance transmission losses in high-density urban districts."

Dr. Pendelton: "An excellent synthesis, Hannah. And Marcus, what about the energy storage infrastructure? In your draft section on utility-scale battery technology, you raised several critical engineering reservations."

Marcus: "Yes, Dr. Pendelton. While lithium-ion battery banks provide essential frequency stabilization, voltage regulation, and grid buffering during peak demand periods, their overall environmental footprint cannot be ignored. The initial capital expenditure remains exorbitantly high for municipal utility providers. Furthermore, current industrial recycling infrastructure for end-of-life lithium and cobalt cells is still severely underdeveloped across Western Europe, creating a major secondary hazardous waste dilemma for local authorities."

Dr. Pendelton: "A very astute observation. Now, regarding your practical empirical case study: you originally proposed evaluating a residential suburb in Munich. However, following our last tutorial discussion, I strongly suggested focusing your empirical analysis on the Hamburg HafenCity commercial redevelopment project."

Hannah: "We reviewed the Hamburg dataset thoroughly last night, Dr. Pendelton, and we completely agree with your recommendation! HafenCity's smart micro-grid integrates real-time demand-response algorithms across thirty commercial buildings, providing much richer and more granular operational data than the Munich residential site."

Marcus: "Though we did notice one intriguing anomaly in the Hamburg winter dataset: during December and January, electrical power output from their building-integrated solar facades dropped by forty-five percent—far more than baseline solar irradiance models predicted."

Hannah: "Right! When we examined the architectural elevation schematics, we discovered that dense clusters of adjacent high-rise commercial towers cast extensive shadows across the solar facade panels during low-angle winter sun hours."

Dr. Pendelton: "Precisely! Architectural shading in high-density urban canyons is a classic design trap in solar building integration. Now, how do you intend to divide the presentation responsibilities for next week's faculty symposium?"

Hannah: "We decided that I will present the quantitative engineering data, empirical efficiency figures, and computational load simulations, while Marcus presents the municipal regulatory frameworks, policy interconnect standards, and financial payback models."

Now look at questions 26 to 30.
Listen carefully and answer questions 26 to 30.

Dr. Pendelton: "That sounds like a very logical and balanced division of labor. Now let us finalize the specific task assignments for completing the final manuscript before Friday's submission deadline. We have five remaining key tasks: the regulatory literature review, the computational load simulation, the municipal engineer interviews, the executive summary draft, and formatting the technical appendices. Who is taking lead on each?"

Marcus: "I have already completed the preliminary analysis for the regulatory literature review on national grid interconnect standards and feed-in tariff policies, so I will take full responsibility for writing that section."

Hannah: "And I am currently running the final Python script for the computational load simulation models and peak demand curve calculations, so I will draft that computational section and generate the statistical charts."

Dr. Pendelton: "Excellent. What about the qualitative field research—specifically interviewing the municipal grid engineers from the Hamburg Energy Bureau?"

Marcus: "Since both of us prepared the interview questionnaire together during our field trip, we agreed that we should conduct the remaining follow-up video interviews jointly and co-author that evaluation section."

Hannah: "Yes, that way neither of us misses key technical nuances during the discussions. As for drafting the overarching executive summary, since I synthesised the core empirical findings in our original abstract, I am happy to author the executive summary text."

Marcus: "Which leaves me with formatting the technical appendices, mathematical proof tables, and schematics to ensure full compliance with the engineering journal's publication style guide."

Dr. Pendelton: "Splendid! It sounds like you have structured your collaboration efficiently. I look forward to reviewing your full manuscript draft on Thursday afternoon. Good luck!"

Hannah & Marcus: "Thank you very much for your guidance, Dr. Pendelton!"

That is the end of Section 3. You now have half a minute to check your answers.`;

const SECTION_4_SCRIPT = `Section 4. You will hear an academic lecture given by Professor Alistair Vance from the Department of Materials Science and Marine Bio-Engineering on biomimetic anti-fouling coatings.
First, you have some time to look at questions 31 to 40.
Now listen carefully and answer questions 31 to 40.

Professor Vance: "Good morning, ladies and gentlemen. Welcome to today's lecture on advanced biomimetic materials. Today, we shall explore how nature-inspired surface engineering is solving one of maritime transportation's most persistent, expensive, and ecologically damaging dilemmas: marine bio-fouling.

Bio-fouling refers to the undesirable accumulation and colonization of marine microorganisms, micro-algae, barnacles, mussels, and tubeworms on artificial submerged structures—most notably commercial ship hulls. When a cargo vessel's hull becomes encrusted with marine biological growth, hydrodynamic drag increases dramatically. Empirical fluid dynamics studies demonstrate that severe bio-fouling can increase vessel fuel consumption by up to thirty percent, generating millions of tons of unnecessary greenhouse gas emissions annually and costing the global maritime shipping industry over thirty billion dollars in extra fuel and mechanical maintenance costs every single year.

Historically, maritime operators countered bio-fouling by painting ship hulls with toxic biocidal coatings. Throughout the mid-twentieth century, heavy industrial paints containing organotin compounds, tributyltin, and toxic copper oxide additives were universally deployed across commercial fleets. While highly effective at poisoning marine larvae before they could adhere, these toxic chemical compounds leached continuously into ocean waters, causing catastrophic endocrine disruption, shell deformation, and reproductive failure in oysters, mollusks, and coastal marine food chains. Consequently, international maritime conventions banned tributyltin globally and strictly restricted copper biocides, compelling materials scientists to engineer eco-friendly physical alternatives.

This brings us to the fascinating field of biomimetic surface engineering—specifically, studying marine organisms that naturally remain pristine and free of bio-fouling despite living in organism-dense ocean waters. 

Consider the fast-swimming pelagic shark. Unlike slow-moving sea turtles, whales, or manatees, which are frequently heavily encrusted with barnacles, shark skin remains impeccably clean and free of biological growth. When examined under high-resolution electron microscopes, shark skin is not smooth; rather, it is covered by millions of microscopic tooth-like structures termed dermal denticles. These tiny denticles feature longitudinal micro-grooves separated by microscopic riblets ranging from ten to eighty micrometers in width. 

This precise micro-topography disrupts the hydrodynamic boundary layer of water flowing over the skin, creating localized vortex micro-turbulence that makes it physically impossible for free-swimming barnacle cyprid larvae, algal spores, or bacterial colonies to establish a permanent attachment. Crucially, this bio-defense mechanism relies entirely on physical topography rather than chemical toxicity.

Inspired by this physiological phenomenon, materials engineers fabricated synthetic silicone elastomers embedded with microscopic riblet patterns modeled on dermal denticles. In rigorous laboratory flume trials, these micro-textured biomimetic surfaces reduced bacterial settlement by almost eighty-five percent and completely prevented barnacle adhesion without releasing a single toxic chemical molecule into the surrounding aquatic environment.

However, translating these laboratory successes to commercial supertankers presents significant engineering challenges. The chief hurdle remains long-term durability. Commercial cargo ships remain at sea for up to five years between dry-dock maintenance overhauls. Standard synthetic micro-textures exposed to turbulent ocean waves, floating debris, and harbor friction gradually suffer mechanical abrasion, smoothing out the microscopic riblets and diminishing their anti-fouling efficacy over time.

To overcome mechanical wear, researchers are currently combining shark-skin micro-textures with super-hydrophobic surface chemistry inspired by the lotus leaf. The lotus leaf achieves self-cleaning properties through a dual-scale hierarchy of microscopic bumps coated in hydrophobic wax crystals, causing water droplets to roll off smoothly while sweeping away surface dust and organic contaminants.

Beyond maritime shipping, these non-toxic anti-fouling surfaces are finding transformative commercial applications in medical engineering. Hospital equipment, urinary catheter tubes, and surgical instrument surfaces engineered with biomimetic micro-textures are currently undergoing clinical trials, demonstrating a remarkable ability to suppress bacterial biofilm formation without relying on heavy antibiotic chemical sterilization.

In conclusion, as international environmental regulations tighten, biomimetic surface engineering represents the future of sustainable material science: delivering non-toxic, highly effective, and environmentally harmonious solutions modeled on millions of years of evolutionary refinement.

Thank you very much for your attention today. In our next lecture, we shall examine self-healing bio-concrete materials.

That is the end of Section 4. You now have one minute to check your answers to the complete Listening Examination.`;

const FULL_LISTENING_SCRIPT = `${SECTION_1_SCRIPT}\n\n${SECTION_2_SCRIPT}\n\n${SECTION_3_SCRIPT}\n\n${SECTION_4_SCRIPT}`;

export const CAMBRIDGE_18_SET: MockExamSet = {
    id: 'practice-18',
    title: 'Academic Practice Set 18 · Full Pilot Test',
    source: 'Original Practice Audio (Practice-Calibrated Format)',
    badge: 'Complete Pilot Test · Academic',
    level: 'B2-C1',
    format: 'Academic',
    listeningTitle: 'Shikhor Full 4-Section Listening Simulation',
    listeningScript: FULL_LISTENING_SCRIPT,
    listeningSections: {
      1: {
        sectionNumber: 1,
        title: 'Section 1: Community Center Venue Hire & Facility Registration',
        isAvailable: true,
        script: SECTION_1_SCRIPT
      },
      2: {
        sectionNumber: 2,
        title: 'Section 2: Riverside Heritage Park & Botanical Nature Reserve',
        isAvailable: true,
        script: SECTION_2_SCRIPT
      },
      3: {
        sectionNumber: 3,
        title: 'Section 3: Academic Seminar on Sustainable Urban Micro-Grids',
        isAvailable: true,
        script: SECTION_3_SCRIPT
      },
      4: {
        sectionNumber: 4,
        title: 'Section 4: University Lecture on Biomimetic Materials & Marine Bio-Fouling',
        isAvailable: true,
        script: SECTION_4_SCRIPT
      }
    },
    readingTitle: 'Practice Set 18 ACADEMIC READING TEST · COMPLETE 3-PASSAGE EXAMINATION',
    readingPassage: `PASSAGE 1: THE NEUROBIOLOGY OF BILINGUALISM & COGNITIVE RESERVE

[A] In an increasingly interconnected global economy, the acquisition and daily deployment of multiple spoken languages has shifted from a rarefied intellectual pastime to an ubiquitous socio-economic necessity. Beyond its obvious geopolitical utility and cross-cultural communicative power, modern cognitive neuroscience has uncovered remarkable structural and functional adaptations within the human multilingual brain. For well over half a century, traditional pedagogical theory hypothesized that juggling two distinct linguistic codes simultaneously imposed a severe cognitive burden on developing minds, allegedly resulting in vocabulary deficits, communicative interference, and academic delay among juvenile polyglots. Early twentieth-century educational psychologists frequently advised immigrant families to abandon their ancestral heritage languages at home, fearing that dual-language exposure would fracture a child's foundational linguistic competence. However, the advent of cutting-edge functional magnetic resonance imaging (fMRI), diffusion tensor imaging, magnetoencephalography, and positron emission tomography has utterly dismantled this antiquated deficit model, revealing instead that multilingualism serves as a profound catalyst for lifelong neural plastic expansion, grey-matter density preservation, and enhanced cognitive flexibility across the human lifespan.

[B] Among the most startling breakthroughs in contemporary cognitive neurology is the discovery that lifelong bilingualism builds substantial "Cognitive Reserve"—a biological cushion or resilience that protects the brain against structural damage, traumatic insult, or age-related neuropathology. In landmark retrospective and prospective clinical trials evaluating cohorts of Alzheimer's patients across hospitals in Toronto, Edinburgh, and Hyderabad, polyglot individuals consistently demonstrated a 4-to-5-year delay in the onset of clinical neurodegenerative symptoms compared to socioeconomically and educationally matched monolingual control subjects. What astonished neurophysiologists was that post-mortem histological analyses and high-resolution structural brain scans revealed equal volumes of physical neurofibrillary tangles, beta-amyloid plaque accumulation, and temporal lobe cortical atrophy in both groups. Yet, despite identical underlying physical degradation, bilingual subjects retained clear cognitive lucidity, episodic recall, and functional independence significantly longer—Outperforming expectations even when structural pathology was advanced. The multilingual brain had successfully constructed alternative neural circuits and compensatory synaptic pathways across frontal and parietal regions, effectively bypassing damaged cortical regions to maintain executive communication.

[C] Why does this extraordinary neurological fortification take place? High-resolution neuroimaging reveals that in the bilingual brain, both linguistic systems remain in a state of continuous, simultaneous activation, even when the individual is conversing exclusively in a single language. Consequently, whenever an English-French bilingual prepares to utter a sentence, lexical items, syntactic structures, and phonological representations from both languages fire concurrently within the cerebral cortex. Eye-tracking experiments and event-related potential (ERP) recordings confirm that hearing the initial syllable of a word in one language transiently activates phonologically similar words in the speaker's second language. To prevent chaos and maintain coherent discourse, the brain's executive control network—headquartered in the dorsolateral prefrontal cortex, anterior cingulate cortex, caudate nucleus, and basal ganglia—must relentlessly exercise subconscious inhibitory control, suppressing the competing non-target language while selectively amplifying the intended target utterance. This uninterrupted subconscious mental exercise functions as high-intensity interval training for synaptic connections, systematically strengthening executive functioning, working memory capacity, spatial conflict resolution, and task-switching agility.

[D] Significantly, this neuroplastic bounty is by no means restricted to individuals who acquired multiple tongues in early infancy. While childhood bilingualism unquestionably facilitates effortless native-like phonological acquisition and automated intuitive grammar parsing, recent longitudinal studies demonstrate that late-stage adult second language acquisition triggers robust structural neurogenesis, dendritic branching, and white matter structural integrity. Adult learners engaged in intensive language immersion exhibit statistically significant volume expansions in the hippocampus, superior temporal gyrus, and inferior frontal cortex after merely three months of dedicated study. Furthermore, the constant cognitive effort required by adult minds to navigate novel morphological rules, tonal contrasts, and foreign vocabulary generates denser myelination along the corpus callosum and fronto-parietal neural tracts. Public health researchers increasingly compare the cognitive dividends of adult language learning to regular cardiovascular exercise and complex musical training. Even modest conversational practice in a newly acquired language stimulates dopaminergic reward pathways and enhances attentional network connectivity across aging cerebral hemispheres. Educational neurologists therefore advocate integrating foreign-language curricula not only into primary school classrooms, but also into community lifelong-learning academies and senior citizen wellness centers. Consequently, mastering a foreign language in mature adulthood stands as one of the most cost-effective, accessible, and efficacious non-pharmacological interventions available for lifelong neurological preservation against cognitive decline and age-related neurodegeneration.


PASSAGE 2: SUSTAINABLE URBAN MICRO-GRIDS & DECENTRALIZED ENERGY ARCHITECTURE

[E] Centralized electrical grid infrastructure, originally conceptualized during the second industrial revolution, depended almost exclusively upon colossal fossil-fuel power generation plants located far from urban population centers. These centralized facilities generated vast quantities of high-voltage electricity, transmitting it across sprawling national grids composed of thousands of kilometers of overhead copper and aluminum lines and step-down transformer substations. However, this legacy architecture suffers from a fundamental thermodynamic weakness: transmission and distribution (T&D) losses. As electrical currents traverse long-distance high-voltage lines, Joule heating resistance converts a substantial portion of the generated energy into dissipated atmospheric heat. In modern industrial nations, T&D losses routinely consume between six and eight percent of total national electricity production before power ever reaches municipal end consumers, and in rapidly developing megacities with aging transformer networks, losses can exceed twelve percent. In response to urgent climate mitigation directives and rising urban energy demands, municipal engineers and power systems researchers are pioneering urban micro-grids—localized, semi-autonomous energy ecosystems that generate, store, and distribute electricity directly at the point of consumption using distributed renewable resources such as building-integrated solar photovoltaic arrays, vertical-axis micro-wind turbines, and ground-source geothermal heat pumps.

[F] The operational stability and commercial viability of decentralized urban micro-grids hinge fundamentally upon advanced battery energy storage systems (BESS). Because renewable solar and wind resources are inherently intermittent—fluctuating dramatically with cloud cover, wind velocity, and day-night cycles—utility-scale battery storage banks are required to perform sub-second frequency stabilization, voltage regulation, and peak-demand load buffering. During peak sunlight hours, excess generated solar power is directed into lithium-ion battery banks or vanadium redox flow cells; during evening peak consumption windows, stored chemical energy is converted back into synchronized alternating current via solid-state inverters to power urban residential and commercial buildings. Nevertheless, municipal utility directors and environmental economists express significant reservations regarding the widespread adoption of current battery infrastructure. The initial capital expenditure for industrial-grade lithium-ion BESS installations remains exorbitantly high for local government budgets. Furthermore, the global recycling supply chain for end-of-life lithium, cobalt, and nickel cells remains dangerously underdeveloped, raising acute secondary environmental contamination concerns and resource extraction ethics dilemmas for municipal waste management authorities across Western Europe and North America.

[G] Despite these financial and logistical hurdles, pioneering urban deployments demonstrate the transformative potential of decentralized micro-grid architecture. A premier global case study is the Hamburg HafenCity commercial redevelopment project in Germany. HafenCity's intelligent micro-grid integrates automated real-time demand-response algorithms across thirty commercial high-rise towers, dynamically shifting energy loads between solar facade arrays, underground geothermal reserves, and thermal heat storage vaults based on predictive meteorological models and real-time electricity pricing. During severe storms when the macro-grid experiences voltage sags, the HafenCity network can seamlessly enter "island mode," detaching from the regional utility grid to sustain critical hospital, emergency lighting, and telecommunication operations independently. However, empirical analysis of the HafenCity dataset revealed a critical design challenge: during winter months, electrical output from building-integrated solar facade panels experienced an unexpected forty-five percent drop—far exceeding baseline seasonal solar irradiance declines. Architectural investigation revealed that dense clusters of neighboring high-rise commercial towers cast extensive shadows across lower facade panels during low-angle winter sunlight hours. Overcoming urban canyon shading constraints requires sophisticated three-dimensional computational load simulation modeling, specialized micro-inverter topology, and adaptive smart-grid interconnect regulations. When designed effectively, urban micro-grids virtually eliminate long-distance transmission loss while empowering modern cities with localized energy autonomy and carbon neutrality.

[G2] Furthermore, the macroeconomic framework supporting urban micro-grids is evolving rapidly through innovative feed-in tariffs, municipal green bond financing, and peer-to-peer energy trading platforms. By allowing private building owners and residential cooperatives to sell excess midday solar generation back to neighboring commercial tenants or electric vehicle charging hubs via automated smart contracts, urban micro-grids convert static building envelopes into dynamic revenue-generating assets. Bidirectional vehicle-to-grid (V2G) charging stations further augment urban storage capacity by allowing parked municipal electric bus fleets and commuter vehicles to discharge backup power into neighborhood distribution feeders during early-evening demand spikes. Municipal energy planners project that scaling decentralized micro-grids across major European metropolitan districts could eliminate up to forty million metric tons of carbon emissions annually while reducing peak-load stress on national grid substations by over thirty percent during extreme climate events.


PASSAGE 3: BIOMIMETIC SURFACE ENGINEERING & MARINE BIO-FOULING MITIGATION

[H] Marine bio-fouling—the relentless biological colonization and accumulation of marine microorganisms, micro-algae, barnacles, macro-mussels, and calcareous tubeworms on submerged artificial structures—represents one of the most formidable, persistent, and costly challenges facing the global maritime industry. Within mere hours of a newly painted vessel entering seawater, dissolved organic macromolecules adhere to the hull to form a conditioning film, rapidly colonized by bacterial biofilms and diatom slime that subsequently attract macro-fouling larvae. When a commercial cargo vessel, oil tanker, or container ship operates in ocean waters, its submerged hull rapidly becomes encrusted with thick layers of biological growth. This biological encrustation severely degrades the hydrodynamic profile of the vessel, dramatically increasing skin-friction water drag during transit. To maintain scheduled cruising speed against this drag penalty, ship propulsion engines must consume vastly higher volumes of heavy bunker fuel oil. Rigorous fluid dynamics assessments demonstrate that severe hull bio-fouling increases vessel fuel consumption by up to thirty percent. Globally, this hydrodynamic penalty forces commercial fleets to burn millions of additional metric tons of fossil fuel annually, dumping millions of tons of excess carbon dioxide, sulfur oxides, and nitrogen oxides into the atmosphere while costing the global shipping industry upwards of thirty billion dollars every year in extra fuel expenditures and dry-dock scraping maintenance operations.

[I] For over half a century, international shipping operators combated hull bio-fouling by applying heavy industrial biocidal paints directly to ship hulls. Throughout the mid-and-late twentieth century, marine paints impregnated with organotin chemical compounds—most notably tributyltin (TBT)—and toxic cuprous oxide additives were deployed almost universally across commercial and naval fleets. While TBT self-polishing copolymer paints were undeniably effective at poisoning marine larvae before they could adhere to steel plates, their environmental toxicity proved catastrophic. Chemically stable organotin compounds leached continuously from ship hulls into harbor sediments and coastal estuaries, persisting in marine muds for decades and causing severe endocrine disruption, shell malformation in commercial Pacific oysters, imposex reproductive sterilization in marine gastropod snails, and widespread bioaccumulation across pelagic food chains. Recognizing the unfolding ecological disaster, the International Maritime Organization (IMO) enacted a complete global ban on tributyltin coatings under the AFS Convention, strictly limiting chemical biocides and tasking materials scientists with engineering completely non-toxic physical anti-fouling alternatives.

[J] This regulatory imperative ignited rapid advancement in biomimetic surface engineering—the scientific discipline of studying natural biological organisms that have evolved mechanisms to maintain pristine, foul-free surfaces despite living in organism-dense aquatic ecosystems. A classic biological archetype is the fast-swimming pelagic shark. Unlike slow-moving marine organisms such as humpback whales, loggerhead sea turtles, or manatees, which are frequently encrusted with heavy barnacle colonies, pelagic sharks remain strikingly clean. High-resolution scanning electron microscopy reveals that shark skin is not smooth; rather, it is composed of millions of overlapping microscopic tooth-like scales termed dermal denticles. These denticles feature longitudinal micro-grooves or "riblets" spaced between ten and eighty micrometers apart. This subtle micro-topography disrupts the fluid boundary layer flowing over the shark's body, generating localized micro-vortex turbulence and high shear stress that renders it physically impossible for free-swimming barnacle cyprid larvae, algal zoospores, or bacterial biofilms to establish a permanent mechanical attachment. Crucially, this defense relies entirely on physical surface topography and nano-mechanics rather than chemical toxicity.

[K] Inspired by shark skin physiology, materials engineers fabricated flexible synthetic silicone elastomers and polyurethane films embedded with microscopic riblet topographies. In rigorous laboratory flume trials and static ocean immersion tests, these biomimetic micro-textured surfaces achieved a remarkable eighty-five percent reduction in bacterial settlement and completely prevented barnacle attachment without releasing toxic chemical residues into surrounding waters. To overcome mechanical abrasion during long multi-year sea voyages, researchers are currently combining micro-riblet topographies with super-hydrophobic surface chemistries inspired by the sacred lotus leaf (Nelumbo nucifera). The lotus leaf utilizes a dual-scale micro-and-nanostructure coated in epicuticular hydrophobic wax crystals, causing water droplets to bead up at high contact angles and roll off smoothly, sweeping away surface debris. Beyond commercial shipping, these biomimetic anti-fouling surfaces are finding breakthrough medical applications, where micro-textured urinary catheters, endotracheal tubes, surgical tools, and hospital equipment are clinically proven to suppress hazardous bacterial biofilm formation without relying on heavy chemical antibiotics or triggering microbial antibiotic resistance.

[L] Ultimately, the convergence of biomimetic surface engineering, advanced roll-to-roll nanolithography, and eco-friendly polymer synthesis represents a monumental paradigm shift in global material science. By transitioning away from toxic biocidal poisons toward physical, nature-inspired surface topographies, human engineering aligns itself with millions of years of evolutionary elegance. As international maritime decarbonization mandates tighten across global trade corridors, non-toxic biomimetic coatings will serve as an indispensable cornerstone of sustainable marine transportation, preserving oceanic ecosystems while driving global industrial efficiency.`,
    writingPrompt: "In many countries, an increasing number of young people are choosing to take a gap year between secondary school and university. Do the advantages of this trend outweigh the disadvantages? Give reasons for your answer and include any relevant examples from your own knowledge or experience. (Minimum 250 words)",
    task1Type: 'chart',
    task1Prompt: "The chart below shows the percentage of households with access to high-speed broadband internet in five different European nations between 2010 and 2024. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. (Minimum 150 words)",
    task1Model: `The bar chart delineates the proportion of households possessing high-speed broadband internet connectivity across five European nations—namely the United Kingdom, Germany, Sweden, France, and Spain—measured at two-year intervals from 2010 to 2024.

Overall, it is immediately apparent that household broadband penetration experienced substantial growth in all five surveyed countries over the fourteen-year timeframe. Sweden consistently registered the highest connectivity rates throughout the entire period, whereas Spain initially recorded the lowest figures before demonstrating the most dramatic relative acceleration.

In 2010, Sweden led the cohort with approximately 62% of households connected to high-speed networks, closely followed by the United Kingdom and Germany at 54% and 49% respectively. In contrast, France and Spain lagged noticeably behind, registering initial adoption levels of 38% and 27%.

By 2024, disparity among the five nations had narrowed considerably as universal digital access initiatives took effect. Sweden attained near-universal saturation at 96%, with the United Kingdom and Germany following closely at 93% and 91%. Spain achieved an impressive threefold expansion to reach 88%, thereby overtaking France, which plateaued at 84%.`,
    modelEssay: `In contemporary education, deferring university matriculation for an experiential sabbatical year has transitioned from an elite European novelty into a mainstream global phenomenon. While critics point to academic derailment and economic burdens, I firmly contend that the experiential maturity, vocational clarity, and pragmatic independence cultivated during a structured gap year overwhelmingly eclipse its transient pitfalls.

Chief among the arguments against this hiatus is the potential erosion of academic momentum. Students separated from rigorous scholastic regimens frequently experience cognitive inertia, struggling to reintegrate into intensive lecture cycles, dense reading lists, and strict examination deadlines upon their eventual return to tertiary education. Furthermore, an unstructured sabbatical devoid of meaningful employment or philanthropic engagement can impose severe financial strain on parents, deteriorating into frivolous consumer leisure rather than purposeful personal growth.

Conversely, the psychological and professional dividends of experiential learning are profound. Secondary school leavers typically possess negligible exposure to authentic workplace dynamics or cross-cultural realities. Engaging in structured corporate internships, overseas voluntary teaching, or grassroots social entrepreneurship instills self-reliance, cross-cultural competence, and emotional resilience. Consequently, these undergraduates return to the lecture hall with acute academic focus, having validated their career aspirations against practical industry demands rather than theoretical speculation. Longitudinal employment data consistently demonstrate that graduates who completed productive gap years secure career placements faster and exhibit superior workplace leadership skills.

In conclusion, although the threat of diminished scholastic discipline demands meticulous advance planning and budgetary prudence, the transformational maturity, emotional independence, and career direction engendered by a sabbatical year render it an unequivocally advantageous milestone for young adults embarking upon higher education.`,
    questions: [
      // ==================== LISTENING SECTION 1 (QUESTIONS 1 - 10) ====================
      {
        id: 1,
        section: 'listening',
        type: 'Form Completion (Spelling)',
        prompt: '1. Applicant Family Name (spelled in recording):',
        correctAnswer: 'THORNTON',
        explanation: 'The applicant explicitly spells out his surname: T-H-O-R-N-T-O-N.'
      },
      {
        id: 2,
        section: 'listening',
        type: 'Form Completion (Phone Number)',
        prompt: '2. Primary Contact Mobile Number (watch for self-correction!):',
        correctAnswer: '07892411503',
        explanation: 'The caller states landline 01632 960882 then immediately self-corrects: "My apologies, landline is disconnected... active mobile is 07892 411503".'
      },
      {
        id: 3,
        section: 'listening',
        type: 'Form Completion (Date)',
        prompt: '3. Event Date (Day & Month):',
        correctAnswer: '14TH OCTOBER',
        acceptableAnswers: ['14 OCTOBER', 'OCTOBER 14', '14TH OF OCTOBER'],
        explanation: 'The applicant confirms the selected date is Saturday, 14th of October.'
      },
      {
        id: 4,
        section: 'listening',
        type: 'Form Completion (Event Purpose)',
        prompt: '4. Primary Event Purpose:',
        correctAnswer: 'ART EXHIBITION',
        explanation: 'The caller explains the event is a charity art exhibition and community workshop.'
      },
      {
        id: 5,
        section: 'listening',
        type: 'Multiple Choice (Room Selection)',
        prompt: '5. Which function suite did the applicant reserve?',
        options: ['A) Oakridge Main Hall', 'B) Riverside Suite', 'C) Garden Pavilion'],
        correctAnswer: 'B) Riverside Suite',
        explanation: 'The coordinator recommends the Riverside Suite on the ground floor, which the applicant accepts.'
      },
      {
        id: 6,
        section: 'listening',
        type: 'Short Answer (Capacity)',
        prompt: '6. Expected total attending guests:',
        correctAnswer: '85',
        acceptableAnswers: ['EIGHTY FIVE', 'EIGHTY-FIVE', '85 GUESTS', '85 PEOPLE'],
        explanation: 'The applicant estimates approximately 85 attending guests during peak hours.'
      },
      {
        id: 7,
        section: 'listening',
        type: 'Form Completion (Equipment)',
        prompt: '7. Additional technical equipment requested:',
        correctAnswer: 'PROJECTOR',
        explanation: 'The applicant requests an overhead digital projector and wireless microphone.'
      },
      {
        id: 8,
        section: 'listening',
        type: 'Form Completion (Facility Access)',
        prompt: '8. Ancillary facility access required:',
        correctAnswer: 'KITCHEN',
        explanation: 'The applicant confirms full access to the commercial kitchen is needed for serving refreshments.'
      },
      {
        id: 9,
        section: 'listening',
        type: 'Short Answer (Deposit)',
        prompt: '9. Refundable security deposit amount (£):',
        correctAnswer: '150',
        explanation: 'The coordinator states the mandatory refundable security deposit is £150.'
      },
      {
        id: 10,
        section: 'listening',
        type: 'Short Answer (Time)',
        prompt: '10. Key collection time on Saturday morning:',
        correctAnswer: '08:30',
        explanation: 'The duty caretaker makes key collection available at 08:30 AM sharp.'
      },

      // ==================== LISTENING SECTION 2 (QUESTIONS 11 - 20) ====================
      {
        id: 11,
        section: 'listening',
        type: 'Map Labelling (Building A)',
        prompt: '11. Building A (near West Arch entrance):',
        options: ['A) Visitor Information Center', 'B) Riverside Cafe Terrace', 'C) Children\'s Play Area', 'D) Wildlife Observation Hide'],
        correctAnswer: 'A) Visitor Information Center',
        explanation: 'Building A immediately after West Arch is the Visitor Information Center.'
      },
      {
        id: 12,
        section: 'listening',
        type: 'Map Labelling (Point D)',
        prompt: '12. Point D (beside North Marsh Pond):',
        options: ['A) Native Tree Nursery', 'B) Visitor Information Center', 'C) Wildlife Observation Hide', 'D) Children\'s Play Area'],
        correctAnswer: 'C) Wildlife Observation Hide',
        explanation: 'Point D situated beside North Marsh Pond is the Wildlife Observation Hide.'
      },
      {
        id: 13,
        section: 'listening',
        type: 'Map Labelling (Point F)',
        prompt: '13. Point F (along East Boundary fence):',
        options: ['A) Native Tree Nursery', 'B) Riverside Cafe Terrace', 'C) Heritage Orchard', 'D) Visitor Center'],
        correctAnswer: 'A) Native Tree Nursery',
        explanation: 'Point F along the far eastern boundary is the Native Tree Nursery.'
      },
      {
        id: 14,
        section: 'listening',
        type: 'Map Labelling (Point B)',
        prompt: '14. Point B (adjacent to Central Fountain):',
        options: ['A) Children\'s Discovery Play Area', 'B) Riverside Cafe Terrace', 'C) Wildlife Observation Hide', 'D) West Arch Archway'],
        correctAnswer: 'B) Riverside Cafe Terrace',
        explanation: 'Point B directly adjacent to the fountain basin is the Riverside Cafe Terrace.'
      },
      {
        id: 15,
        section: 'listening',
        type: 'Map Labelling (Building C)',
        prompt: '15. Building C (behind Heritage Orchard):',
        options: ['A) Visitor Information Center', 'B) Children\'s Discovery Play Area', 'C) Native Tree Nursery', 'D) Wildlife Hide'],
        correctAnswer: 'B) Children\'s Discovery Play Area',
        explanation: 'Building C tucked behind the orchard is the Children\'s Discovery Play Area.'
      },
      {
        id: 16,
        section: 'listening',
        type: 'Multiple Choice (Pass Rates)',
        prompt: '16. Which visitor group qualifies for discounted £5 park passes?',
        options: ['A) School children under 12', 'B) Local senior citizens and university students', 'C) Registered military veterans'],
        correctAnswer: 'B) Local senior citizens and university students',
        explanation: 'Ranger Clara announces that local senior citizens and university students qualify for the £5 rate.'
      },
      {
        id: 17,
        section: 'listening',
        type: 'Multiple Choice (Closing Hours)',
        prompt: '17. What time do the park gates close during autumn months (from 1st October)?',
        options: ['A) 17:00 (5:00 PM)', 'B) 19:30 (7:30 PM)', 'C) 18:00 (6:00 PM)'],
        correctAnswer: 'C) 18:00 (6:00 PM)',
        explanation: 'During autumn starting 1st October, main gates close strictly at 18:00 (6:00 PM).'
      },
      {
        id: 18,
        section: 'listening',
        type: 'Multiple Choice (Parking)',
        prompt: '18. Where must weekend visitors park their private vehicles?',
        options: ['A) In the South Overflow Car Park', 'B) Along West Arch Cobblestone Avenue', 'C) At the Town Center Multistory'],
        correctAnswer: 'A) In the South Overflow Car Park',
        explanation: 'Ranger Clara clarifies that weekend visitors are strictly required to use the South Overflow Car Park.'
      },
      {
        id: 19,
        section: 'listening',
        type: 'Matching (Volunteer Schedule)',
        prompt: '19. Volunteer Activity: Tree Planting & Woodland Care',
        options: ['A) First Sunday of each month', 'B) Alternate Wednesdays', 'C) Saturdays only'],
        correctAnswer: 'C) Saturdays only',
        explanation: 'The Tree Planting team meets on Saturdays only from 09:30 to 12:30.'
      },
      {
        id: 20,
        section: 'listening',
        type: 'Matching (Volunteer Schedule)',
        prompt: '20. Volunteer Activity: Stream Water Quality Monitoring',
        options: ['A) First Sunday of each month', 'B) Every Friday afternoon', 'C) Saturdays only'],
        correctAnswer: 'A) First Sunday of each month',
        explanation: 'The Stream Water Quality team operates on the first Sunday of each month.'
      },

      // ==================== LISTENING SECTION 3 (QUESTIONS 21 - 30) ====================
      {
        id: 21,
        section: 'listening',
        type: 'Multiple Choice (Core Advantage)',
        prompt: '21. What primary advantage of urban micro-grids does Hannah highlight?',
        options: ['A) Reduced reliance on lithium battery banks', 'B) Lower transmission and distribution energy losses', 'C) Cheaper initial installation costs'],
        correctAnswer: 'B) Lower transmission and distribution energy losses',
        explanation: 'Hannah emphasizes that local power generation virtually eliminates long-distance transmission losses.'
      },
      {
        id: 22,
        section: 'listening',
        type: 'Multiple Choice (Storage Challenges)',
        prompt: '22. What concern does Marcus raise regarding battery storage infrastructure?',
        options: ['A) High capital costs and recycling challenges', 'B) Excessive thermal heat generation', 'C) Short battery cell lifespans'],
        correctAnswer: 'A) High capital costs and recycling challenges',
        explanation: 'Marcus notes high initial capital expenditure and underdeveloped industrial recycling infrastructure.'
      },
      {
        id: 23,
        section: 'listening',
        type: 'Multiple Choice (Case Study Choice)',
        prompt: '23. Dr. Pendelton advises the students to focus their empirical case study on:',
        options: ['A) A residential suburb in Munich', 'B) A solar farm in Bavaria', 'C) The Hamburg HafenCity commercial redevelopment'],
        correctAnswer: 'C) The Hamburg HafenCity commercial redevelopment',
        explanation: 'Dr. Pendelton strongly recommends focusing analysis on the Hamburg HafenCity project.'
      },
      {
        id: 24,
        section: 'listening',
        type: 'Multiple Choice (Winter Anomaly)',
        prompt: '24. What caused the 45% solar output drop in the Hamburg winter dataset?',
        options: ['A) Snow accumulation on solar panels', 'B) Shading from adjacent high-rise commercial towers', 'C) Electrical inverter malfunctions'],
        correctAnswer: 'B) Shading from adjacent high-rise commercial towers',
        explanation: 'Hannah explains that dense clusters of high-rise commercial towers cast extensive shadows during low winter sun hours.'
      },
      {
        id: 25,
        section: 'listening',
        type: 'Multiple Choice (Presentation Roles)',
        prompt: '25. How will Hannah and Marcus divide their upcoming symposium presentation?',
        options: [
          'A) Hannah presents technical data; Marcus covers policy and finance',
          'B) Marcus presents computational models; Hannah covers regulatory history',
          'C) Both students will present all slides jointly'
        ],
        correctAnswer: 'A) Hannah presents technical data; Marcus covers policy and finance',
        explanation: 'Hannah presents quantitative engineering data while Marcus covers municipal regulatory frameworks.'
      },
      {
        id: 26,
        section: 'listening',
        type: 'Matching (Task Assignment)',
        prompt: '26. Task Assignment: Regulatory Literature Review',
        options: ['A) Hannah', 'B) Marcus', 'C) Both Hannah and Marcus'],
        correctAnswer: 'B) Marcus',
        explanation: 'Marcus states he has completed preliminary notes and takes full responsibility for the literature review.'
      },
      {
        id: 27,
        section: 'listening',
        type: 'Matching (Task Assignment)',
        prompt: '27. Task Assignment: Computational Load Simulation Models',
        options: ['A) Hannah', 'B) Marcus', 'C) Both Hannah and Marcus'],
        correctAnswer: 'A) Hannah',
        explanation: 'Hannah is running the Python script for the computational load simulation models.'
      },
      {
        id: 28,
        section: 'listening',
        type: 'Matching (Task Assignment)',
        prompt: '28. Task Assignment: Interviewing Municipal Grid Engineers',
        options: ['A) Hannah', 'B) Marcus', 'C) Both Hannah and Marcus'],
        correctAnswer: 'C) Both Hannah and Marcus',
        explanation: 'Marcus and Hannah agree to conduct follow-up video interviews jointly.'
      },
      {
        id: 29,
        section: 'listening',
        type: 'Matching (Task Assignment)',
        prompt: '29. Task Assignment: Drafting Executive Summary',
        options: ['A) Hannah', 'B) Marcus', 'C) Both Hannah and Marcus'],
        correctAnswer: 'A) Hannah',
        explanation: 'Hannah synthesised the core empirical findings and authors the executive summary.'
      },
      {
        id: 30,
        section: 'listening',
        type: 'Matching (Task Assignment)',
        prompt: '30. Task Assignment: Formatting Technical Appendices & Schematics',
        options: ['A) Hannah', 'B) Marcus', 'C) Both Hannah and Marcus'],
        correctAnswer: 'B) Marcus',
        explanation: 'Marcus handles formatting technical appendices, mathematical proof tables, and schematics.'
      },

      // ==================== LISTENING SECTION 4 (QUESTIONS 31 - 40) ====================
      {
        id: 31,
        section: 'listening',
        type: 'Note Completion (Fuel Impact)',
        prompt: '31. Severe bio-fouling on commercial ship hulls increases fuel consumption by up to:',
        correctAnswer: '30%',
        acceptableAnswers: ['30 PERCENT', 'THIRTY PERCENT'],
        explanation: 'Professor Vance states empirical studies show bio-fouling increases fuel consumption by up to 30%.'
      },
      {
        id: 32,
        section: 'listening',
        type: 'Note Completion (Chemicals)',
        prompt: '32. Traditional toxic biocidal coatings contained organotin compounds and:',
        correctAnswer: 'COPPER',
        explanation: 'The lecturer notes mid-twentieth century paints contained organotin compounds and toxic copper additives.'
      },
      {
        id: 33,
        section: 'listening',
        type: 'Note Completion (Anatomy)',
        prompt: '33. Shark skin is covered by millions of microscopic tooth-like structures called dermal:',
        correctAnswer: 'DENTICLES',
        explanation: 'Professor Vance explains shark skin features microscopic tooth-like structures termed dermal denticles.'
      },
      {
        id: 34,
        section: 'listening',
        type: 'Sentence Completion (Adhesion)',
        prompt: '34. Microscopic surface riblets prevent marine larvae from forming a permanent:',
        correctAnswer: 'ATTACHMENT',
        explanation: 'The micro-topography makes it impossible for barnacle larvae to establish a permanent attachment.'
      },
      {
        id: 35,
        section: 'listening',
        type: 'Sentence Completion (Mechanism)',
        prompt: '35. Unlike chemical additives, biomimetic surfaces rely purely on physical:',
        correctAnswer: 'TOPOGRAPHY',
        explanation: 'The lecturer stresses that biomimetic mechanisms rely entirely on physical topography rather than chemical toxicity.'
      },
      {
        id: 36,
        section: 'listening',
        type: 'Note Completion (Trial Result)',
        prompt: '36. Laboratory flume trials demonstrated a bacteria settlement reduction of almost:',
        correctAnswer: '85%',
        acceptableAnswers: ['85', '85 percent', '85 per cent', 'eighty-five percent', 'eighty five percent', 'eighty-five'],
        explanation: 'Laboratory flume trials reduced bacterial settlement by almost eighty-five percent (85%).'
      },
      {
        id: 37,
        section: 'listening',
        type: 'Sentence Completion (Engineering Hurdle)',
        prompt: '37. The chief engineering challenge for commercial ship deployment remains long-term:',
        correctAnswer: 'DURABILITY',
        explanation: 'Professor Vance emphasizes that the chief hurdle for commercial cargo ships remains long-term durability.'
      },
      {
        id: 38,
        section: 'listening',
        type: 'Multiple Choice (Natural Inspiration)',
        prompt: '38. Which natural organism inspired the super-hydrophobic self-cleaning surface chemistry?',
        options: ['A) Marine sponge spicules', 'B) Lotus leaf microstructure', 'C) Gecko toe pads'],
        correctAnswer: 'B) Lotus leaf microstructure',
        explanation: 'The lecturer explains that super-hydrophobic self-cleaning surface chemistry is inspired by the lotus leaf.'
      },
      {
        id: 39,
        section: 'listening',
        type: 'Multiple Choice (Medical Application)',
        prompt: '39. What additional commercial application is currently undergoing clinical trials?',
        options: ['A) Food packaging films', 'B) Water desalination membranes', 'C) Hospital equipment and surgical surfaces'],
        correctAnswer: 'C) Hospital equipment and surgical surfaces',
        explanation: 'Hospital equipment and surgical instrument surfaces are currently undergoing clinical trials.'
      },
      {
        id: 40,
        section: 'listening',
        type: 'Multiple Choice (Conclusion)',
        prompt: '40. The lecturer concludes that future biomimetic anti-fouling technologies will be:',
        options: ['A) Completely non-toxic and environmentally harmonious', 'B) Restricted exclusively to military submarines', 'C) More expensive than fossil fuels'],
        correctAnswer: 'A) Completely non-toxic and environmentally harmonious',
        explanation: 'Professor Vance concludes that biomimetic surface engineering delivers non-toxic, eco-harmonious solutions.'
      },

      // ==================== READING PASSAGE 1 (QUESTIONS 41 - 53) ====================
      {
        id: 41,
        passage: 1,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '41. Early pedagogical theory claimed bilingualism enhanced childhood verbal development.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph A clarifies that traditional pedagogical theory hypothesized that juggling two languages caused cognitive delay or communicative interference.'
      },
      {
        id: 42,
        passage: 1,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '42. Bilingual individuals demonstrated a 4-to-5-year delay in noticeable symptoms of Alzheimer’s disease.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'TRUE',
        explanation: 'Paragraph B explicitly confirms: "polyglot individuals consistently demonstrated a 4-to-5-year delay in the onset of clinical neurodegenerative symptoms".'
      },
      {
        id: 43,
        passage: 1,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '43. Late adult second language learners showed structural brain alterations within three months.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'TRUE',
        explanation: 'Paragraph D states that adult learners exhibited statistically significant volume expansions in the hippocampus, superior temporal gyrus, and inferior frontal cortex after merely three months.'
      },
      {
        id: 44,
        passage: 1,
        section: 'reading',
        type: 'Vocabulary in Context',
        prompt: '44. In Paragraph C, the word "inhibitory" is closest in meaning to:',
        options: ['A) Restrictive / suppressing', 'B) Accelerating', 'C) Emotional'],
        correctAnswer: 'A) Restrictive / suppressing',
        explanation: 'Inhibitory control refers to the brain actively holding back or suppressing competing non-target lexical inputs.'
      },
      {
        id: 45,
        passage: 1,
        section: 'reading',
        type: 'Main Idea Matching',
        prompt: '45. Which statement best summarizes the author’s primary thesis in Passage 1?',
        options: [
          'A) Second language learning is only beneficial if acquired during infancy.',
          'B) Lifelong and adult language acquisition stimulates neural plasticity and builds cognitive reserve.',
          'C) Monolinguals suffer severe communicative deficits in commercial environments.'
        ],
        correctAnswer: 'B) Lifelong and adult language acquisition stimulates neural plasticity and builds cognitive reserve.',
        explanation: 'Passage 1 demonstrates that multilingualism builds cognitive reserve and triggers neuroplastic expansion across the lifespan.'
      },
      {
        id: 46,
        passage: 1,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '46. Neuroimaging dismantling the deficit model occurred in the 19th century.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph A clarifies that modern fMRI, diffusion tensor imaging, and PET neuroimaging dismantled the early twentieth-century deficit model.'
      },
      {
        id: 47,
        passage: 1,
        section: 'reading',
        type: 'Note Completion',
        prompt: '47. Cognitive Reserve helps maintain lucidity despite physical:',
        correctAnswer: 'DEGRADATION',
        acceptableAnswers: ['PHYSICAL DEGRADATION', 'ATROPHY', 'PATHOLOGY', 'DAMAGE'],
        explanation: 'Paragraph B states: "despite identical underlying physical degradation, bilingual subjects retained clear cognitive lucidity".'
      },
      {
        id: 48,
        passage: 1,
        section: 'reading',
        type: 'Vocabulary in Context',
        prompt: '48. In Paragraph C, the comparison to "high-intensity interval training" refers to:',
        options: ['A) Uninterrupted subconscious inhibitory control strengthening synaptic connections', 'B) Physical cardiovascular exercise', 'C) Episodic memory loss'],
        correctAnswer: 'A) Uninterrupted subconscious inhibitory control strengthening synaptic connections',
        explanation: 'Paragraph C states that uninterrupted subconscious mental exercise functions as high-intensity interval training for synaptic connections.'
      },
      {
        id: 49,
        passage: 1,
        section: 'reading',
        type: 'Short Answer',
        prompt: '49. Brain structure centered in the executive control network alongside the anterior cingulate cortex:',
        correctAnswer: 'DORSOLATERAL PREFRONTAL CORTEX',
        acceptableAnswers: ['PREFRONTAL CORTEX', 'CAUDATE NUCLEUS', 'BASAL GANGLIA'],
        explanation: 'Paragraph C specifies that the executive control network is headquartered in the dorsolateral prefrontal cortex, anterior cingulate cortex, caudate nucleus, and basal ganglia.'
      },
      {
        id: 50,
        passage: 1,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '50. Post-mortem analyses showed that bilingual Alzheimer’s patients had fewer beta-amyloid plaques than monolinguals.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph B states that post-mortem histological analyses revealed equal volumes of neurofibrillary tangles and beta-amyloid plaque accumulation in both groups.'
      },
      {
        id: 51,
        passage: 1,
        section: 'reading',
        type: 'Multiple Choice',
        prompt: '51. How long before intensive adult language immersion produces measurable brain volume expansions?',
        options: ['A) Three months', 'B) Ten years', 'C) Two weeks'],
        correctAnswer: 'A) Three months',
        explanation: 'Paragraph D confirms statistically significant volume expansions after merely three months of dedicated study.'
      },
      {
        id: 52,
        passage: 1,
        section: 'reading',
        type: 'Short Answer',
        prompt: '52. Two brain regions exhibiting expansion in adult learners:',
        correctAnswer: 'HIPPOCAMPUS AND SUPERIOR TEMPORAL GYRUS',
        acceptableAnswers: [
          'HIPPOCAMPUS, SUPERIOR TEMPORAL GYRUS',
          'HIPPOCAMPUS AND INFERIOR FRONTAL CORTEX',
          'HIPPOCAMPUS, INFERIOR FRONTAL CORTEX',
          'SUPERIOR TEMPORAL GYRUS AND INFERIOR FRONTAL CORTEX',
          'SUPERIOR TEMPORAL GYRUS, INFERIOR FRONTAL CORTEX'
        ],
        explanation: 'Paragraph D states that adult learners exhibit statistically significant volume expansions in the hippocampus, superior temporal gyrus, and inferior frontal cortex.'
      },
      {
        id: 53,
        passage: 1,
        section: 'reading',
        type: 'Short Answer',
        prompt: '53. Childhood polyglot advantage mentioned in Paragraph D:',
        correctAnswer: 'NATIVE-LIKE PHONOLOGICAL ACQUISITION',
        acceptableAnswers: [
          'NATIVE PHONOLOGICAL ACQUISITION',
          'EFFORTLESS NATIVE-LIKE PHONOLOGICAL ACQUISITION',
          'PHONOLOGICAL ACQUISITION',
          'AUTOMATED INTUITIVE GRAMMAR PARSING',
          'INTUITIVE GRAMMAR PARSING',
          'GRAMMAR PARSING'
        ],
        explanation: 'Paragraph D notes that childhood bilingualism facilitates effortless native-like phonological acquisition and automated intuitive grammar parsing.'
      },

      // ==================== READING PASSAGE 2 (QUESTIONS 54 - 66) ====================
      {
        id: 54,
        passage: 2,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '54. In modern industrial nations, transmission and distribution (T&D) losses routinely consume between six and eight percent of total national electricity production.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'TRUE',
        explanation: 'Paragraph E explicitly states that T&D losses routinely consume between six and eight percent of total national electricity production in modern industrial nations.'
      },
      {
        id: 55,
        passage: 2,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '55. In rapidly developing megacities with aging transformer networks, electricity transmission losses never exceed six percent.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph E clarifies that in rapidly developing megacities with aging transformer networks, T&D losses can exceed twelve percent.'
      },
      {
        id: 56,
        passage: 2,
        section: 'reading',
        type: 'Note Completion',
        prompt: '56. Long-distance electrical resistance converts generated energy into dissipated atmospheric heat via Joule:',
        correctAnswer: 'HEATING',
        acceptableAnswers: ['HEATING RESISTANCE', 'RESISTANCE'],
        explanation: 'Paragraph E states that Joule heating resistance converts a substantial portion of generated energy into dissipated atmospheric heat.'
      },
      {
        id: 57,
        passage: 2,
        section: 'reading',
        type: 'Multiple Choice',
        prompt: '57. What device converts stored chemical energy from battery banks into synchronized alternating current during evening peak consumption windows?',
        options: ['A) Step-down copper transformers', 'B) Solid-state inverters', 'C) Vertical-axis micro-wind turbines'],
        correctAnswer: 'B) Solid-state inverters',
        explanation: 'Paragraph F explains that stored chemical energy is converted back into synchronized alternating current via solid-state inverters.'
      },
      {
        id: 58,
        passage: 2,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '58. The global recycling supply chain for end-of-life lithium, cobalt, and nickel battery cells is already fully mature across Western Europe.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph F notes that the global recycling supply chain for end-of-life lithium, cobalt, and nickel cells remains dangerously underdeveloped.'
      },
      {
        id: 59,
        passage: 2,
        section: 'reading',
        type: 'Short Answer',
        prompt: '59. Number of commercial high-rise towers integrated into the Hamburg HafenCity intelligent micro-grid:',
        correctAnswer: '30',
        acceptableAnswers: ['THIRTY', '30 TOWERS', 'THIRTY TOWERS', '30 COMMERCIAL HIGH-RISE TOWERS'],
        explanation: 'Paragraph G states that HafenCity’s intelligent micro-grid integrates automated real-time demand-response algorithms across thirty commercial high-rise towers.'
      },
      {
        id: 60,
        passage: 2,
        section: 'reading',
        type: 'Short Answer',
        prompt: '60. Operating mode in which the HafenCity micro-grid detaches from the regional utility network during severe storms:',
        correctAnswer: 'ISLAND MODE',
        acceptableAnswers: ['ISLAND'],
        explanation: 'Paragraph G explains that during severe storms, the HafenCity network can seamlessly enter "island mode", detaching from the regional utility grid.'
      },
      {
        id: 61,
        passage: 2,
        section: 'reading',
        type: 'Note Completion',
        prompt: '61. Unexpected winter drop percentage in electrical output from HafenCity building-integrated solar facade panels:',
        correctAnswer: '45%',
        acceptableAnswers: ['45', '45 percent', '45 per cent', 'forty-five percent', 'forty five percent', 'forty-five'],
        explanation: 'Paragraph G states that during winter months, electrical output from building-integrated solar facade panels experienced an unexpected forty-five percent drop.'
      },
      {
        id: 62,
        passage: 2,
        section: 'reading',
        type: 'Multiple Choice',
        prompt: '62. What caused the unexpected winter drop in solar facade output at Hamburg HafenCity?',
        options: [
          'A) Defective vanadium redox flow cells',
          'B) Extensive shadows cast across lower facade panels by neighboring high-rise commercial towers',
          'C) Subterranean geothermal cooling failures'
        ],
        correctAnswer: 'B) Extensive shadows cast across lower facade panels by neighboring high-rise commercial towers',
        explanation: 'Paragraph G explains that dense clusters of neighboring high-rise commercial towers cast extensive shadows across lower facade panels during low-angle winter sunlight hours.'
      },
      {
        id: 63,
        passage: 2,
        section: 'reading',
        type: 'Sentence Completion',
        prompt: '63. Private building owners sell excess midday solar generation to neighboring tenants via automated:',
        correctAnswer: 'SMART CONTRACTS',
        acceptableAnswers: ['SMART CONTRACT'],
        explanation: 'Paragraph G2 states that building owners and cooperatives sell excess midday solar generation via automated smart contracts.'
      },
      {
        id: 64,
        passage: 2,
        section: 'reading',
        type: 'Short Answer',
        prompt: '64. Bidirectional charging technology allowing parked electric bus fleets to discharge backup power into neighborhood feeders:',
        correctAnswer: 'VEHICLE-TO-GRID',
        acceptableAnswers: ['V2G', 'VEHICLE TO GRID', 'BIDIRECTIONAL VEHICLE-TO-GRID', 'VEHICLE-TO-GRID (V2G)'],
        explanation: 'Paragraph G2 describes bidirectional vehicle-to-grid (V2G) charging stations.'
      },
      {
        id: 65,
        passage: 2,
        section: 'reading',
        type: 'Note Completion',
        prompt: '65. Projected annual carbon emissions eliminated by scaling micro-grids across European metropolitan districts (in metric tons):',
        correctAnswer: '40 MILLION',
        acceptableAnswers: ['FORTY MILLION', '40 MILLION METRIC TONS', 'FORTY MILLION METRIC TONS'],
        explanation: 'Paragraph G2 projects eliminating up to forty million metric tons of carbon emissions annually.'
      },
      {
        id: 66,
        passage: 2,
        section: 'reading',
        type: 'Note Completion',
        prompt: '66. Percentage reduction in peak-load stress on national grid substations achieved by scaling decentralized micro-grids:',
        correctAnswer: '30%',
        acceptableAnswers: ['30', '30 percent', '30 per cent', 'thirty percent', 'thirty', 'OVER 30%', 'OVER THIRTY PERCENT'],
        explanation: 'Paragraph G2 states that decentralized micro-grids could reduce peak-load stress on national grid substations by over thirty percent.'
      },

      // ==================== READING PASSAGE 3 (QUESTIONS 67 - 80) ====================
      {
        id: 67,
        passage: 3,
        section: 'reading',
        type: 'Note Completion',
        prompt: '67. Percentage by which severe hull bio-fouling increases vessel fuel consumption:',
        correctAnswer: '30%',
        acceptableAnswers: ['30', '30 percent', '30 per cent', 'thirty percent', 'thirty', 'UP TO 30%', 'UP TO THIRTY PERCENT'],
        explanation: 'Paragraph H states that severe hull bio-fouling increases vessel fuel consumption by up to thirty percent.'
      },
      {
        id: 68,
        passage: 3,
        section: 'reading',
        type: 'Note Completion',
        prompt: '68. Annual global cost of marine bio-fouling to the shipping industry in extra fuel and dry-dock maintenance (in dollars):',
        correctAnswer: '30 BILLION',
        acceptableAnswers: ['THIRTY BILLION', '$30 BILLION', '30 BILLION DOLLARS', 'THIRTY BILLION DOLLARS'],
        explanation: 'Paragraph H notes that bio-fouling costs the global shipping industry upwards of thirty billion dollars every year.'
      },
      {
        id: 69,
        passage: 3,
        section: 'reading',
        type: 'Short Answer',
        prompt: '69. Toxic organotin chemical compound banned globally by the International Maritime Organization:',
        correctAnswer: 'TRIBUTYLTIN',
        acceptableAnswers: ['TBT', 'TRIBUTYLTIN (TBT)'],
        explanation: 'Paragraph I identifies tributyltin (TBT) as the toxic organotin compound banned globally by the IMO under the AFS Convention.'
      },
      {
        id: 70,
        passage: 3,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '70. Tributyltin (TBT) coatings leached into coastal estuaries and caused shell malformation in commercial Pacific oysters.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'TRUE',
        explanation: 'Paragraph I confirms that organotin compounds leached into coastal estuaries, causing shell malformation in commercial Pacific oysters.'
      },
      {
        id: 71,
        passage: 3,
        section: 'reading',
        type: 'Short Answer',
        prompt: '71. Reproductive sterilization condition caused by organotin leaching in marine gastropod snails:',
        correctAnswer: 'IMPOSEX',
        acceptableAnswers: ['IMPOSEX REPRODUCTIVE STERILIZATION', 'REPRODUCTIVE STERILIZATION'],
        explanation: 'Paragraph I states that organotin compounds caused imposex reproductive sterilization in marine gastropod snails.'
      },
      {
        id: 72,
        passage: 3,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '72. Slow-moving marine organisms such as humpback whales and manatees remain naturally free of barnacle colonies.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph J states that slow-moving marine organisms such as humpback whales, loggerhead sea turtles, or manatees are frequently encrusted with heavy barnacle colonies.'
      },
      {
        id: 73,
        passage: 3,
        section: 'reading',
        type: 'Short Answer',
        prompt: '73. Overlapping microscopic tooth-like scales covering the skin of fast-swimming pelagic sharks:',
        correctAnswer: 'DERMAL DENTICLES',
        acceptableAnswers: ['DENTICLES'],
        explanation: 'Paragraph J explains that shark skin is composed of millions of overlapping microscopic tooth-like scales termed dermal denticles.'
      },
      {
        id: 74,
        passage: 3,
        section: 'reading',
        type: 'Note Completion',
        prompt: '74. Longitudinal micro-grooves ("riblets") on shark dermal denticles are spaced between ten and eighty:',
        correctAnswer: 'MICROMETERS',
        acceptableAnswers: ['MICROMETERS APART', 'MICROMETRES', 'MICROMETRES APART'],
        explanation: 'Paragraph J states that dermal denticles feature longitudinal micro-grooves or riblets spaced between ten and eighty micrometers apart.'
      },
      {
        id: 75,
        passage: 3,
        section: 'reading',
        type: 'Multiple Choice',
        prompt: '75. How do the microscopic riblets on pelagic shark skin prevent barnacle cyprid larvae from attaching?',
        options: [
          'A) By secreting toxic cuprous oxide biocides',
          'B) By disrupting the fluid boundary layer and generating micro-vortex turbulence and high shear stress',
          'C) By electrically shocking approaching larvae'
        ],
        correctAnswer: 'B) By disrupting the fluid boundary layer and generating micro-vortex turbulence and high shear stress',
        explanation: 'Paragraph J explains that the micro-topography disrupts the fluid boundary layer, generating localized micro-vortex turbulence and high shear stress.'
      },
      {
        id: 76,
        passage: 3,
        section: 'reading',
        type: 'Sentence Completion',
        prompt: '76. Materials engineers fabricated biomimetic micro-textured surfaces using polyurethane films and flexible synthetic silicone:',
        correctAnswer: 'ELASTOMERS',
        acceptableAnswers: ['SILICONE ELASTOMERS', 'SYNTHETIC SILICONE ELASTOMERS'],
        explanation: 'Paragraph K notes that materials engineers fabricated flexible synthetic silicone elastomers and polyurethane films embedded with microscopic riblet topographies.'
      },
      {
        id: 77,
        passage: 3,
        section: 'reading',
        type: 'Note Completion',
        prompt: '77. Bacterial settlement reduction percentage achieved by biomimetic micro-textured surfaces in ocean immersion and flume trials:',
        correctAnswer: '85%',
        acceptableAnswers: ['85', '85 percent', '85 per cent', 'eighty-five percent', 'eighty five percent', 'eighty-five'],
        explanation: 'Paragraph K states that biomimetic micro-textured surfaces achieved an eighty-five percent (85%) reduction in bacterial settlement.'
      },
      {
        id: 78,
        passage: 3,
        section: 'reading',
        type: 'Short Answer',
        prompt: '78. Plant species whose epicuticular hydrophobic wax crystals inspired self-cleaning surface chemistries:',
        correctAnswer: 'SACRED LOTUS',
        acceptableAnswers: ['LOTUS', 'LOTUS LEAF', 'SACRED LOTUS LEAF', 'NELUMBO NUCIFERA'],
        explanation: 'Paragraph K states that super-hydrophobic surface chemistries were inspired by the sacred lotus leaf (Nelumbo nucifera).'
      },
      {
        id: 79,
        passage: 3,
        section: 'reading',
        type: 'True / False / Not Given',
        prompt: '79. Micro-textured urinary catheters and endotracheal tubes rely on heavy chemical antibiotics to suppress bacterial biofilm formation.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        correctAnswer: 'FALSE',
        explanation: 'Paragraph K confirms that micro-textured medical devices suppress hazardous bacterial biofilm formation without relying on heavy chemical antibiotics.'
      },
      {
        id: 80,
        passage: 3,
        section: 'reading',
        type: 'Multiple Choice',
        prompt: '80. Which statement best captures the author’s concluding argument in Paragraph L?',
        options: [
          'A) Non-toxic biomimetic coatings align material engineering with evolutionary principles to advance sustainable marine transport.',
          'B) Tributyltin coatings remain indispensable for modern container ships.',
          'C) Roll-to-roll nanolithography cannot be applied to polymer synthesis.'
        ],
        correctAnswer: 'A) Non-toxic biomimetic coatings align material engineering with evolutionary principles to advance sustainable marine transport.',
        explanation: 'Paragraph L concludes that transitioning from toxic biocides to nature-inspired surface topographies aligns engineering with evolutionary elegance for sustainable marine transport.'
      }
    ]
  };
