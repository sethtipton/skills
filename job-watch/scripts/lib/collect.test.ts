import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildRoleMatcher,
  parseAdzunaPayload,
  parseBuiltInJobsFromHtml,
  parseDiceJobsFromHtml,
  parseFourDayWeekJobsFromState,
  parseGreenhouseJobsFromPayload,
  parseHimalayasJobsFromRss,
  parseLinkedInJobsFromHtml,
  parseRemoteOkJobsFromPayload,
  parseRemoteFrontendJobsFromPayload,
  parseRemotiveJobsFromPayload,
  parseTaleoJobsFromPayload,
  parseUsaJobsPayload,
  parseWeWorkRemotelyJobsFromRss,
  parseYcJobsFromPayload,
} from './collect.js';
import { SourceConfig, TitleTaxonomyConfig } from './types.js';

const titleTaxonomy: TitleTaxonomyConfig = {
  titles: [
    {
      canonical: 'Senior Frontend Engineer',
      role_family: 'frontend_platform',
      seniority: 'senior',
      aliases: ['Frontend Engineer', 'UI Engineer'],
    },
  ],
};

const matcher = buildRoleMatcher(
  [
    {
      id: 'frontend_platform',
      enabled: true,
      role_family: 'frontend_platform',
      target_titles: ['Senior Frontend Engineer'],
      adjacent_titles: ['Frontend Engineer', 'UI Engineer'],
      search_terms: ['frontend engineer'],
    },
  ],
  titleTaxonomy,
);

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'test_source',
    name: 'Test Source',
    enabled: true,
    kind: 'aggregator',
    trust_tier: 'medium',
    official: false,
    fetch_mode: 'http',
    parser: 'html_list',
    url: 'https://example.com/jobs',
    collection_policy: 'public_html',
    automation_policy: 'scheduled_safe',
    risk_tier: 'medium',
    ...overrides,
  };
}

test('parseBuiltInJobsFromHtml returns a normalized job', () => {
  const jobs = parseBuiltInJobsFromHtml(
    source({ id: 'builtin_frontend_remote', url: 'https://builtin.com/jobs' }),
    matcher,
    `
      <div class="job-bounded-responsive">
        <a data-id="job-card-title" href="/jobs/acme/123">Senior Frontend Engineer</a>
        <a data-id="company-title">Acme</a>
        <span class="font-barlow text-gray-04">Remote</span>
        <span class="font-barlow text-gray-04">USA</span>
        <span class="font-barlow text-gray-04">$150,000</span>
      </div>
    `,
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.company, 'Acme');
  assert.equal(jobs[0]?.external_job_id, '123');
});

test('parseDiceJobsFromHtml returns a normalized job', () => {
  const jobs = parseDiceJobsFromHtml(
    source({ id: 'dice_frontend_remote', fetch_mode: 'browser', url: 'https://www.dice.com/jobs' }),
    matcher,
    `
      <div>
        <a data-testid="job-search-job-card-link" href="/detail/abc123"></a>
        <a data-testid="job-search-job-detail-link" href="/detail/abc123">Senior Frontend Engineer</a>
        <a href="/company-profile/acme"><p>Acme</p></a>
        <span>Remote • United States</span>
        <span>Full Time</span>
        <span>$160,000</span>
        <p>React TypeScript design systems accessibility platform work.</p>
      </div>
    `,
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, 'abc123');
  assert.equal(jobs[0]?.employment_type, 'full_time');
});

test('parseLinkedInJobsFromHtml returns a normalized job', () => {
  const jobs = parseLinkedInJobsFromHtml(
    source({ id: 'linkedin_frontend_search', fetch_mode: 'browser_login', url: 'https://www.linkedin.com/jobs/search' }),
    `
      <ul>
        <li>
          <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/987654321/?trk=public_jobs_topcard-title">Senior Frontend Engineer</a>
          <h3 class="base-search-card__title">Senior Frontend Engineer</h3>
          <h4 class="base-search-card__subtitle">Acme</h4>
          <span class="job-search-card__location">Remote</span>
          <time datetime="2026-03-24">1 day ago</time>
        </li>
      </ul>
    `,
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, '987654321');
  assert.equal(jobs[0]?.posted_at, '2026-03-24');
});

test('parseFourDayWeekJobsFromState returns a normalized job', () => {
  const jobs = parseFourDayWeekJobsFromState(
    source({ id: 'fourdayweek_frontend_remote' }),
    matcher,
    {
      list: {
        jobs_list: {
          itemIds: [42],
          items: {
            '42': {
              id: 42,
              title: 'Senior Frontend Engineer',
              company_name: 'Acme',
              location_original: 'Remote, US',
              type: 'Full Time',
              salary_lower: 150000,
              salary_upper: 180000,
              salary_currency: '$',
              salary_period: 'year',
              url: '/jobs/acme-42',
              description: '<p>React and accessibility</p>',
              posted: 1711234567,
              is_remote: true,
            },
          },
        },
      },
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, '42');
  assert.equal(jobs[0]?.remote_policy, 'remote');
});

test('parseRemotiveJobsFromPayload returns a normalized job', () => {
  const jobs = parseRemotiveJobsFromPayload(
    source({ id: 'remotive_remote_jobs' }),
    matcher,
    {
      jobs: [
        {
          id: 55,
          title: 'Senior Frontend Engineer',
          company_name: 'Acme',
          candidate_required_location: 'Worldwide',
          job_type: 'Full Time',
          salary: '$150k',
          url: 'https://remotive.com/remote-jobs/software-dev/senior-frontend-engineer-55',
          description: '<p>TypeScript and design systems</p>',
          publication_date: '2026-03-22T00:00:00',
        },
      ],
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, '55');
});

test('parseUsaJobsPayload returns a normalized job', () => {
  const jobs = parseUsaJobsPayload(
    source({ id: 'usajobs_federal', connector: 'usajobs', collection_policy: 'official_api' }),
    matcher,
    {
      SearchResult: {
        SearchResultItems: [
          {
            MatchedObjectId: 'JOA123',
            MatchedObjectDescriptor: {
              PositionID: 'FED-123',
              PositionTitle: 'IT Specialist (Web Developer)',
              PositionURI: 'https://www.usajobs.gov/job/123',
              OrganizationName: 'USDS',
              PositionLocationDisplay: 'Remote',
              PositionSchedule: [{ Name: 'Full Time' }],
              UserArea: {
                Details: {
                  JobSummary: 'Frontend engineering with React and accessibility.',
                  MajorDuties: ['Build design systems'],
                  PublicationStartDate: '2026-03-20T00:00:00',
                  PositionRemuneration: [
                    { MinimumRange: '150000', MaximumRange: '180000', RateIntervalCode: 'PA' },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, 'FED-123');
  assert.equal(jobs[0]?.company, 'USDS');
});

test('parseAdzunaPayload returns a normalized job', () => {
  const jobs = parseAdzunaPayload(
    source({ id: 'adzuna_remote_frontend', connector: 'adzuna', collection_policy: 'official_api' }),
    matcher,
    {
      results: [
        {
          id: 'adz-123',
          title: 'Senior Frontend Engineer',
          description: 'React, TypeScript, accessibility, design systems.',
          redirect_url: 'https://www.adzuna.com/redirect/adz-123',
          created: '2026-03-21T00:00:00',
          contract_time: 'full_time',
          salary_min: 150000,
          salary_max: 180000,
          company: { display_name: 'Acme' },
          location: { display_name: 'Remote' },
        },
      ],
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, 'adz-123');
  assert.match(jobs[0]?.compensation ?? '', /\$150,000/);
});

test('parseGreenhouseJobsFromPayload returns a normalized job', () => {
  const jobs = parseGreenhouseJobsFromPayload(
    source({
      id: 'acme_greenhouse',
      name: 'Acme Greenhouse Board',
      url: 'https://boards.greenhouse.io/acme',
      connector: 'greenhouse',
      collection_policy: 'public_ats_api',
    }),
    matcher,
    'acme',
    {
      jobs: [
        {
          id: 321,
          internal_job_id: 654,
          title: 'Senior Frontend Engineer',
          absolute_url: 'https://boards.greenhouse.io/acme/jobs/321',
          location: { name: 'Remote' },
          updated_at: '2026-03-20T00:00:00Z',
          content: '<p>React, TypeScript, accessibility, and design systems.</p>',
        },
      ],
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.company, 'Acme');
  assert.equal(jobs[0]?.external_job_id, '654');
  assert.equal(jobs[0]?.canonical_source_key, 'greenhouse::acme::654');
});

test('parseTaleoJobsFromPayload returns a normalized job', () => {
  const jobs = parseTaleoJobsFromPayload(
    source({
      id: 'ohio_state_it_taleo',
      name: 'Ohio State IT Jobs Taleo',
      kind: 'government',
      trust_tier: 'high',
      official: true,
      url: 'https://dasstateoh.taleo.net/careersection/oh_ext/jobsearch.ftl?lang=en',
    }),
    matcher,
    {
      requisitionList: [
        {
          jobId: '139370',
          contestNo: '26000278',
          column: [
            'Senior Frontend Engineer',
            '26000278',
            'Developmental Disabilities - Central Office',
            '["OHIO-Franklin County-Columbus"]',
            '',
            'Full-time',
            '$43.09/hour',
          ],
          linkedColumn: 0,
          locationsColumns: [3],
        },
      ],
      pagingData: { currentPageNo: 1, pageSize: 25, totalCount: 1 },
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, '139370');
  assert.match(jobs[0]?.url ?? '', /jobdetail\.ftl\?job=139370/);
  assert.equal(jobs[0]?.company, 'Developmental Disabilities - Central Office');
});

test('parseRemoteFrontendJobsFromPayload returns a normalized job', () => {
  const jobs = parseRemoteFrontendJobsFromPayload(
    source({
      id: 'remote_frontend_jobs',
      name: 'Remote Frontend Jobs',
      url: 'https://www.remotefrontendjobs.com/',
    }),
    matcher,
    {
      props: {
        pageProps: {
          jobs: [
            {
              id: 'abc123',
              board: 'remotefrontendjobs',
              author: 'Acme',
              categories: 'React, TypeScript, Design Systems',
              company: { name: 'Acme' },
              createdAt: '2026-03-27T00:00:00.000Z',
              location: 'Remote',
              salary: '$180K',
              title: 'Senior Frontend Engineer',
              link: 'https://example.com/jobs/acme-frontend',
            },
          ],
        },
      },
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, 'abc123');
  assert.equal(jobs[0]?.remote_policy, 'remote');
  assert.equal(jobs[0]?.company, 'Acme');
});

test('parseWeWorkRemotelyJobsFromRss returns a normalized job', () => {
  const jobs = parseWeWorkRemotelyJobsFromRss(
    source({
      id: 'weworkremotely_frontend_us',
      name: 'We Work Remotely Front End US Search',
      url: 'https://weworkremotely.com/categories/remote-front-end-programming-jobs',
    }),
    matcher,
    `
      <rss><channel><item>
        <title>Acme: Senior Frontend Engineer</title>
        <link>https://weworkremotely.com/remote-jobs/acme-senior-frontend-engineer</link>
        <region>Anywhere in the World</region>
        <skills>React, TypeScript, Design Systems</skills>
        <category>Front-End Programming</category>
        <type>Full-Time</type>
        <description><![CDATA[<p>Build React interfaces and reusable components.</p>]]></description>
        <pubDate>Thu, 26 Mar 2026 11:07:26 GMT</pubDate>
      </item></channel></rss>
    `,
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.company, 'Acme');
  assert.equal(jobs[0]?.employment_type, 'full_time');
  assert.equal(jobs[0]?.external_job_id, 'acme-senior-frontend-engineer');
});

test('parseHimalayasJobsFromRss returns a normalized job', () => {
  const jobs = parseHimalayasJobsFromRss(
    source({
      id: 'himalayas_worldwide_web',
      name: 'Himalayas Worldwide Web Search',
    }),
    matcher,
    `
      <rss><channel><item>
        <title><![CDATA[Senior Frontend Engineer]]></title>
        <description><![CDATA[Build product UI with React and TypeScript.]]></description>
        <link>https://himalayas.app/companies/acme/jobs/senior-frontend-engineer</link>
        <category><![CDATA[Frontend-Engineering]]></category>
        <pubDate>Thu, 26 Mar 2026 11:07:26 GMT</pubDate>
        <himalayasJobs:companyName>Acme</himalayasJobs:companyName>
        <himalayasJobs:locationRestriction>United States</himalayasJobs:locationRestriction>
        <content:encoded><![CDATA[<p>Design systems, accessibility, React, TypeScript.</p>]]></content:encoded>
      </item></channel></rss>
    `,
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.company, 'Acme');
  assert.equal(jobs[0]?.location, 'United States');
  assert.equal(jobs[0]?.remote_policy, 'remote');
});

test('parseRemoteOkJobsFromPayload applies stricter frontend filtering', () => {
  const jobs = parseRemoteOkJobsFromPayload(
    source({
      id: 'remoteok_frontpage',
      name: 'Remote OK Front Page',
      url: 'https://remoteok.com/',
    }),
    matcher,
    [
      { last_updated: 1774540882 } as never,
      {
        id: 1,
        company: 'Noise Co',
        position: 'Senior Developer Backend Search',
        location: 'Remote',
        tags: ['frontend', 'backend'],
        description: '<p>Backend services with some frontend collaboration.</p>',
        url: 'https://remoteok.com/remote-jobs/backend-role-1',
        apply_url: 'https://remoteok.com/remote-jobs/backend-role-1',
        date: '2026-03-26T00:00:00Z',
      },
      {
        id: 2,
        company: 'Acme',
        position: 'Lead Front End Software Engineer',
        location: 'Remote',
        tags: ['front-end', 'react', 'typescript', 'full-time'],
        description: '<p>Build React and TypeScript interfaces, accessibility, and design systems.</p>',
        url: 'https://remoteok.com/remote-jobs/front-end-role-2',
        apply_url: 'https://remoteok.com/remote-jobs/front-end-role-2',
        date: '2026-03-26T00:00:00Z',
      },
    ],
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.company, 'Acme');
  assert.equal(jobs[0]?.employment_type, 'full_time');
  assert.equal(jobs[0]?.external_job_id, '2');
});

test('parseYcJobsFromPayload returns engineering jobs for later enrichment', () => {
  const jobs = parseYcJobsFromPayload(
    source({
      id: 'ycombinator_jobs',
      name: 'Y Combinator Jobs',
      url: 'https://www.ycombinator.com/jobs',
    }),
    {
      props: {
        jobPostings: [
          {
            id: 91394,
            title: 'Senior Frontend Engineer',
            url: '/companies/acme/jobs/frontend-role',
            location: 'Remote (US)',
            type: 'Full-time',
            role: 'eng',
            roleSpecificType: 'Full stack',
            prettyRole: 'Engineering',
            salaryRange: '$150K - $190K',
            equityRange: '0.10% - 0.20%',
            skills: ['React', 'TypeScript'],
            companyName: 'Acme',
            companyOneLiner: 'Developer tools for frontend teams',
          },
          {
            id: 222,
            title: 'Account Executive',
            url: '/companies/acme/jobs/sales-role',
            role: 'sales',
            companyName: 'Acme',
          },
        ],
      },
    },
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.external_job_id, '91394');
  assert.equal(jobs[0]?.company, 'Acme');
  assert.match(jobs[0]?.url ?? '', /ycombinator\.com\/companies\/acme\/jobs\/frontend-role/);
});
