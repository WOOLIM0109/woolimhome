-- 12/22 정리 뒤에 새로 어긋난 칼럼 분류 4건을 정해 둔 아홉 개로 맞춥니다.
-- 이제 생성 쪽에서 막으므로(lib/columns/categories.ts) 더는 생기지 않습니다.
-- 분류만 바꿉니다. 그사이 사람이 고친 글은 건드리지 않습니다.

UPDATE column_posts AS p
SET category = v.category
FROM (
  VALUES
    ('7ec2cb25-7db8-4d1b-896c-af21bc962d75'::uuid, '투자유치/IR', '사업계획서·IR'),
    ('ac3249bd-f267-408a-b209-0382af7634e5'::uuid, '', '정부지원사업·정책자금'),
    ('91694519-6224-49dd-a435-09c9fa237a2f'::uuid, '경영컨설팅', '제조·현장'),
    ('510e0906-c187-432d-94af-fde9c4b653a3'::uuid, '기업인증·제품인증·해외인증', '기업인증·기술사업화')
) AS v(id, old_category, category)
WHERE p.id = v.id
  AND coalesce(p.category, '') = v.old_category;
