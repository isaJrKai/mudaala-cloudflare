import { describe, expect, it } from 'bun:test'
import { cleanPublicShowroomSections, publicShowroomCopy } from './public-copy.ts'

describe('public showroom copy', () => {
  it('removes known template-editor prompts but preserves merchant-authored copy', () => {
    expect(publicShowroomCopy(' Add here a welcome Message ')).toBeNull()
    expect(publicShowroomCopy('A SIMPLE SUBSECTION')).toBeNull()
    expect(publicShowroomCopy('A welcome to our shop')).toBe('A welcome to our shop')
  })

  it('omits sections that contain only editor prompts', () => {
    expect(cleanPublicShowroomSections([
      { heading: 'A simple subsection', body: 'More about the product you are selling' },
      { heading: 'Our story', body: 'Made with care in Kampala.' },
    ])).toEqual([
      { heading: 'Our story', body: 'Made with care in Kampala.', photoUrl: null },
    ])
  })

  it('keeps a photo-only section when it has visual content', () => {
    expect(cleanPublicShowroomSections([
      { heading: 'A simple subsection', photoUrl: '/uploads/showroom.jpg' },
    ])).toEqual([
      { heading: undefined, body: undefined, photoUrl: '/uploads/showroom.jpg' },
    ])
  })
})